#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
dx="$repo/dx"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-duration-options.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

cat > options.dx <<'DX'
(import std/cli)
(import std/command)
(import std/duration)
(import std/text)
(export/fn run [(limit duration/T) (delay duration/T) (samples (array/T duration/T))] unit/T
  (cli/println (text/format limit " " delay " " (array/length samples))))
(fn main [] unit/T
  (cli/parse-as "demo" "Read durations."
    (command/combine3
      (command/required-duration-option "limit" "l"
        :bounds (command/duration-bounds :min (duration/of-milliseconds 0)))
      (command/duration-or "delay" (duration/of-milliseconds 1250) "d")
      (command/durations "sample" "s" :bounds (command/duration-bounds :max (duration/of-milliseconds 1000)))
      run)))
DX
"$dx" build options.dx -o options.wasm
wasmtime run options.wasm -h > help
grep -Fxq 'Usage: demo [OPTIONS] --limit <DURATION>' help
grep -Fq -- '--limit <DURATION> (required) (units: ns, us, ms, s) (at least 0 ns)' help
grep -Fq -- '--sample <DURATION> (repeatable) (units: ns, us, ms, s) (at most 1 s)' help
grep -Fq -- '--delay <DURATION> (units: ns, us, ms, s) (default: 1.25 s)' help
[[ $(wasmtime run options.wasm -l1.02s) == '1.02 s 1.25 s 0' ]] || false
[[ $("$dx" run options.dx --limit='1 ms' -d-1ns --sample=1us -s1s) == '1 ms -1 ns 2' ]] || false
status=0
wasmtime run options.wasm -l0.5ns -l1s >out 2>err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq "demo: invalid --limit '0.5ns', expected a duration in ns, us, ms or s" err
status=0
wasmtime run options.wasm -l0ns -s1s -s1001ms --sample=2ms >out 2>err || status=$?
[[ $status == 2 && ! -s out ]] || false
grep -Fxq "demo: invalid --sample '1001ms', expected at most 1 s" err

set -C
cat > positional.dx <<'DX'
(import std/cli)
(import std/command)
(import std/duration)
(import std/option)
(import std/text)

(fn show [(start duration/T) (step duration/T) (end (option/T duration/T)) (tail (array/T duration/T))] unit/T
  (cli/println (text/format start "," step "," (option/value-or end (duration/of-milliseconds 0)) "," (array/length tail))))

(fn main [] unit/T
  (cli/parse-as "schedule" "Read durations."
    (command/combine4
      (command/required-duration "start")
      (command/optional-duration-or "step" (duration/of-milliseconds 1250) "Step size."
        :bounds (command/duration-bounds :min (duration/of-milliseconds 2) :max (duration/of-milliseconds 1250)))
      (command/optional-duration "end")
      (command/rest-durations "extra")
      show)))
DX
set +C
"$dx" build positional.dx -o schedule.wasm
wasmtime run schedule.wasm -h > help
grep -Fxq 'Usage: schedule [OPTIONS] <start> [step] [end] [extra...]' help
grep -Fxq '      Step size. (units: ns, us, ms, s) (between 2 ms and 1.25 s inclusive) (default: 1.25 s)' help
[[ $(wasmtime run schedule.wasm -- -1ns) == '-1 ns,1.25 s,0 ns,0' ]] || false
[[ $("$dx" run positional.dx -- -1s 2ms 3us 4ns 5s) == '-1 s,2 ms,3 us,2' ]] || false
schedule_error() {
  local message=$1 status=0
  shift
  wasmtime run schedule.wasm "$@" >out 2>err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "schedule: $message" err
}
schedule_error 'missing argument <start>'
schedule_error "invalid start '1h', expected a duration in ns, us, ms or s" 1h
schedule_error "invalid step '0.1ns', expected a duration in ns, us, ms or s" 1s 0.1ns
schedule_error "invalid step '1ms', expected between 2 ms and 1.25 s inclusive" 1s 1ms
schedule_error "invalid extra '4', expected a duration in ns, us, ms or s" 1s 2ms 3s 4 5s
if [[ ${1-} == --native ]]; then
  "$dx" build positional.dx --format native -o schedule
  env -i PATH=/nonexistent ./schedule --help | cmp - help
  [[ $(env -i PATH=/nonexistent ./schedule -- -1ns) == '-1 ns,1.25 s,0 ns,0' ]] || false
fi

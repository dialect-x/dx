#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
dx="$repo/dx"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

cat > options.dx <<'DX'
(import std/cli)
(import std/duration)
(import std/text)
(fn run [(limit duration/T) (delay duration/T) (samples (array/T duration/T))] unit/T
  (cli/println (text/format limit " " delay " " (array/length samples))))
(fn main [] unit/T
  (cli/parse-as "demo" "Read durations."
    (cli/combine3
      (cli/required-duration-option "limit" "l")
      (cli/duration-or "delay" (duration/of-milliseconds 1250) "d")
      (cli/durations "sample" "s")
      run)))
DX
"$dx" build options.dx -o options.wasm
wasmtime run options.wasm -h > help
grep -Fxq 'Usage: demo [OPTIONS] --limit <DURATION>' help
grep -Fq -- '--delay <DURATION> (units: ns, us, ms, s) (default: 1.25 s)' help
[[ $(wasmtime run options.wasm -l1.02s) == '1.02 s 1.25 s 0' ]]
[[ $("$dx" run options.dx --limit='1 ms' -d-1ns --sample=1us -s1s) == '1 ms -1 ns 2' ]]
status=0
wasmtime run options.wasm -l0.5ns -l1s >out 2>err || status=$?
[[ $status == 2 && ! -s out ]]
grep -Fxq "demo: invalid --limit '0.5ns', expected a duration in ns, us, ms or s" err

# Isolate parser reachability from default rendering and output formatting.
for kind in flag duration; do
  cat > "$kind.dx" <<DX
(import std/cli)
(fn main [] unit/T
  (let _ (cli/parse-as "demo" "" (cli/$kind "value")) ()))
DX
  "$dx" build "$kind.dx" --format wat -o "$kind.wat"
  if grep -Fq 'monotonic-clock' "$kind.wat"; then exit 1; fi
done
# Only duration parsing needs the signed i64 overflow threshold.
grep -Fq -- '-922337203685477580' duration.wat
if grep -Fq -- '-922337203685477580' flag.wat; then exit 1; fi
if grep -Fq 'i64.div_s' duration.wat; then exit 1; fi

#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
dx="$repo/dx"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-clock.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > pure.dx <<'DX'
(import std/clock)
(import std/duration)
(import std/text)
(import std/task-group :as group)
(fn unused [] clock/T (clock/now))
(fn timeout [] bool/T :effects []
  (match ((group/create i32/T) 1 :timeout (duration/of-milliseconds 1))
    ((Some open)
      (match (group/check-deadline open (duration/of-milliseconds 1))
        ((Updated state) (match (group/outcome state) ((TimedOut) true) (_ false)))
        (_ false)))
    (_ false)))
(fn main [] unit/T
  (match (duration/parse "0.012345678s")
    ((Some elapsed)
      (if (and (timeout) (i64/= (duration/milliseconds elapsed) (i64/from-i32 12))
        (text/= (text/of elapsed) "12.345678 ms")) () (trap)))
    ((None) (trap))))
DX
"$dx" run pure.dx
"$dx" build pure.dx -o pure.wasm
cat > sample.dx <<'DX'
(import std/clock)
(import std/duration)
(import std/text)
(import std/task-group :as group)

(fn check-timer [(origin clock/T)] bool/T
  (let/* [
    (open (match ((group/create i32/T) 1 :timeout (duration/of-milliseconds 1))
      ((Some state) state) (_ (trap))))
    (active (match (group/admit open) ((Admitted _ next) next) (_ (trap))))
    (elapsed (clock/since origin))]
    (and
      (match (group/maybe-remaining active elapsed)
        ((Some left) (i64/= (duration/nanoseconds left) (i64/from-i32 1)))
        (_ false))
      (match (group/check-deadline active (clock/since origin))
        ((Stop _ waiting) (= (group/active waiting) 1))
        (_ false)))))

(fn main [] unit/T
  (let/* [
    (start (clock/now))
    (end (clock/now))
    (same (clock/between start end))
    (total (clock/since start))]
    (if (and (i64/= (duration/nanoseconds same) (i64/from-i32 0))
      (i64/= (duration/nanoseconds total) (i64/literal "1234567890"))
      (text/= (text/of total) "1.23456789 s")
      (check-timer (clock/now)))
      () (trap))))
DX
"$dx" build sample.dx -o sample.wasm
clock=wasi:clocks/monotonic-clock@0.2.0
"$dx" build "$repo/tests/clock-imports.dx" -o imports.wasm
wasmtime run imports.wasm pure < pure.wasm
wasmtime run imports.wasm sample < sample.wasm
"$dx" build --module "$repo/tests/clock-source.dx" -o ticks.wasm
"$dx" build "$repo/tests/clock-check.dx" -o check.wasm
wasmtime run --preload "$clock=ticks.wasm" --preload sample=sample.wasm check.wasm
if "$dx" run sample.dx 2>err; then exit 1; fi
grep -Fq 'requires --allow-clock' err
if "$dx" build --allow-clock sample.dx -o invalid.wasm 2>err; then exit 1; fi
grep -Fq 'Configure grants' err

cat > clock.dx <<'DX'
(import std/clock)
(import std/duration)
(fn main [] unit/T
  (let elapsed (clock/since (clock/now))
    (if (i64/< (duration/nanoseconds elapsed) (i64/from-i32 0)) (trap) ())))
DX
"$dx" build clock.dx -o clock.wasm
wasmtime run --preload "$clock=$repo/tools/monotonic-clock.wat" clock.wasm
if [[ $OSTYPE == darwin* || $HOSTTYPE == aarch64 || $HOSTTYPE == arm64 || ${1-} == --native ]]; then
  "$dx" run --allow-clock clock.dx
  if "$dx" run clock.dx 2>err; then exit 1; fi
  grep -Fq 'requires --allow-clock' err
  "$dx" run --source-map --allow-clock clock.dx
  cat > fail.dx <<'DX'
(import std/clock)
(fn main [] unit/T
  (do (clock/now) (trap)))
DX
  plain=0
  mapped=0
  "$dx" run --allow-clock fail.dx >out 2>err || plain=$?
  [[ $plain != 0 && ! -s out ]] || exit 1
  "$dx" run --source-map --allow-clock fail.dx >out 2>err || mapped=$?
  [[ $mapped == "$plain" && ! -s out ]] || exit 1
  grep -Fq 'fail.dx:3:19' err
  if "$dx" run --source-map clock.dx 2>err; then exit 1; fi
  grep -Fq 'requires --allow-clock' err
fi
if [[ ${1-} != --native ]]; then exit 0; fi
# Only the proposed dependency reads the clock.
(
  mkdir shop previous replacement proposal
  printf '%s\n' '(library "shop" (depend n (path "../previous")))' > shop/lib.dx
  printf '%s\n' '(library "shop" (depend n (path "../replacement")))' > proposal/lib.dx
  printf '%s\n' '(library "price" (expose quote))' > previous/lib.dx
  cp previous/lib.dx replacement/lib.dx
  printf '%s\n' '(export/fn amount [] i32/T 42) ; Returns the price.' > previous/quote.dx
  printf '%s\n' '(import std/clock)' '(export/fn amount [] i32/T (do (clock/now) 43)) ; Reads the current price.' > replacement/quote.dx
  printf '%s\n' '(import std/cli)' '(import n/quote)' '(fn main [] unit/T (cli/println (quote/amount)))' > shop/main.dx
  "$dx" build --workspace . shop/main.dx --format native -o accepted
  if "$dx" build --workspace . --candidate proposal shop/main.dx --format native -o preview 2>err; then exit 1; fi
  grep -Fq 'requires --allow-clock' err
  [[ ! -e preview ]] || false
  "$dx" build --workspace . --allow-clock --candidate proposal shop/main.dx --format native -o preview
  [[ $(PATH='' ./preview) == 43 && $(PATH='' ./accepted) == 42 ]] || false
  "$dx" build --workspace . shop/main.dx --format native -o current
  [[ $(PATH='' ./current) == 42 ]] || false
)
if "$dx" build clock.dx --format native -o denied 2>err; then exit 1; fi
grep -Fq 'requires --allow-clock' err
[[ ! -e denied ]] || exit 1
"$dx" build --allow-clock clock.dx --format native -o timed-clock
env -i PATH=/nonexistent ./timed-clock
"$dx" run --allow-clock --read-dir "$PWD" clock.dx
# Only the Linux x86-64 host provides the restricted Wasm linker.
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  if "$dx" inspect clock.wasm >out; then exit 1; fi
  grep -Fxq "DENY $clock now (no grant)" out
  "$dx" inspect --allow-wasi "$clock" clock.wasm >out
  grep -Fxq "GRANT $clock now" out
  "$dx" run --allow-wasi "$clock" clock.wasm
  if "$dx" run --allow-wasi "$clock" --deny-wasi "$clock" clock.wasm 2>err; then exit 1; fi
  grep -Fq 'explicit deny' err
fi
cp "$repo/tests/fixtures/cli/time.dx" time.dx
"$dx" build --allow-clock --allow-run /bin/sh time.dx --format native -o timed
# Grants belong to the current invocation, including when the previous build allowed both.
(
  # Only the default compiler can bypass Node on a verified command cache hit.
  if [[ -z ${DX_COMPILER-} ]] && jq -n 'empty | stderr' 2>/dev/null && sha256sum time.dx | sha256sum --check --strict --status 2>/dev/null; then
    mkdir warm
    printf '%s\n' '#!/bin/sh' 'exit 71' > warm/node
    chmod +x warm/node
    export PATH="$work/warm:$PATH"
  fi
  if "$dx" run time.dx -- /bin/sh -c 'echo started' >out 2>err; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fq 'requires --allow-clock' err
  if "$dx" run --allow-clock time.dx -- /bin/sh -c 'echo started' >out 2>err; then exit 1; fi
  [[ ! -s out ]] || exit 1
  grep -Fxq 'requires --allow-run /bin/sh' err
  "$dx" run --allow-clock --allow-run /bin/sh time.dx -- /bin/sh -c 'echo granted' >out 2>err
  grep -Fxq granted out
  "$dx" run --source-map --allow-clock --allow-run /bin/sh time.dx -- /bin/sh -c 'echo mapped' >out 2>err
  grep -Fxq mapped out
)
if ./timed /bin/echo 2>err; then exit 1; fi
grep -Fxq 'requires --allow-run /bin/echo' err
status=0
./timed -- /bin/sh -c 'echo hello; exit 17' >out 2>err || status=$?
[[ $status == 17 && $(cat out) == hello ]] || exit 1
grep -Exq '[0-9]+(\.[0-9]*[1-9])? (ns|us|ms|s)' err

./timed --help >help
grep -Fq -- '--max <DURATION>' help
grep -Fq '(units: ns, us, ms, s) (at least 0 ns)' help
./timed -m60s -- /bin/sh -c 'echo within' >out 2>err
[[ $(cat out) == within ]] || exit 1
status=0
./timed --max=0ns -- /bin/sh -c 'echo completed' >out 2>err || status=$?
[[ $status == 1 && $(cat out) == completed ]] || exit 1
grep -Fxq 'time: exceeded 0 ns' err
status=0
./timed --max 0ns -- /bin/sh -c 'exit 17' >out 2>err || status=$?
[[ $status == 17 ]] || exit 1
if grep -Fq 'exceeded' err; then exit 1; fi
status=0
./timed -m-1ns --max=1s -- /bin/sh -c 'echo started' >out 2>err || status=$?
[[ $status == 2 && ! -s out ]] || exit 1
grep -Fxq "time: invalid --max '-1ns', expected at least 0 ns" err
for bad in -1ns 1.1ns; do
  status=0
  ./timed --max "$bad" -- /bin/sh -c 'echo started' >out 2>err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq -- '--max' err
done

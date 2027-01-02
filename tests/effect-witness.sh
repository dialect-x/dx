#!/usr/bin/env bash
# Distinguishes the first forbidden import from other exits, including unrelated traps.
set -euCo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-effect-witness.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
verify/effect-replay.sh prepare "$work" "$1"

program() {
  wasm-tools parse - <<WAT | base64 | tr -d '\n'
(module
  (import "env" "read" (func \$read (result i32)))
  (import "env" "tick" (func \$tick (result i32)))
  (import "env" "write" (func \$write (result i32)))
  (func (export "root") (param i32) (result i32)
    $1))
WAT
}

witness() (
  # Bound the CPU time if a regression lets the program reach the infinite loop.
  ulimit -t 5
  verify/effect-replay.sh witness "$work" "$work/$1.jsonl" "$2"
)

reject() {
  if witness "$1" "$2" 2> "$work/$1.err"; then
    echo "Accepted invalid effect witness $1" >&2
    exit 1
  fi
  grep -Fq "$3" "$work/$1.err" || { cat "$work/$1.err" >&2; exit 1; }
}

# The input must reach root and permitted calls must return zero.
loop=$(program '
  (if (i32.ne (local.get 0) (i32.const 7)) (then unreachable))
  (if (call $tick) (then unreachable))
  (if (call $write) (then unreachable))
  (drop (call $read))
  (loop (br 0))
  unreachable')
tick=$(program 'call $tick')
printf '{"wasm":"%s","input":7,"setup":"tick"}\n' "$loop" > "$work/valid.jsonl"
printf '{"wasm":"%s","input":0,"denied":["tick"]}\n' "$tick" >> "$work/valid.jsonl"
witness valid 2

reversed=$(program 'call $read drop call $tick drop call $read')
printf '{"wasm":"%s","input":0,"setup":"tick"}\n' "$reversed" > "$work/reversed.jsonl"
reject reversed 1 "result 0 didn't match"

# A successful witness must not leave its marker set for the next case.
trap_only=$(program 'unreachable')
printf '{"wasm":"%s","input":0,"denied":["tick"]}\n' "$tick" "$trap_only" > "$work/unrelated.jsonl"
reject unrelated 2 "result 0 didn't match"

# Construction alone cannot witness a denial during callback execution.
printf '{"wasm":"%s","input":0,"setup":"tick","denied":["tick"]}\n' "$tick" > "$work/returned.jsonl"
reject returned 1 'expected trap'

# Fuel exhaustion before the first import cannot establish a violation.
stalled=$(program '(loop (br 0)) unreachable')
printf '{"wasm":"%s","input":0}\n' "$stalled" > "$work/stalled.jsonl"
reject stalled 1 'all fuel consumed'

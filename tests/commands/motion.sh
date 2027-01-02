#!/usr/bin/env bash
# Compares the core motion export with a unit walk and checks the lifted component.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx motion XXXXXX")
trap 'rm -rf -- "$work"' EXIT
work=$(cd "$work" && pwd -P)
cd "$repo"
source tests/commands/binary.sh
wit=wit/motion/0.1.0
world=dx:motion/simulation@0.1.0
core=$work/motion.wasm
component=$work/simulation.wasm
./dx build --module tests/fixtures/component/motion/motion.dx -o "$core"
wasm-tools component embed --world "$world" "$wit" "$core" |
  wasm-tools component new - -o "$component"
wasm-tools validate "$component"

# Instantiation without a registered host also verifies that the core has no imports.
binary_module "$work/motion" >"$work/check.wast"
./dx run tests/fixtures/motion.dx >>"$work/check.wast"
[[ $(grep -Fc '(assert_return ' "$work/check.wast") == 12100 ]] || false

boundary() {
  local expected=$1 start=$2 velocity=$3 ticks=$4 limit=$5
  printf '(assert_return (invoke "position" (i32.const %s) (i32.const %s) (i32.const %s) (i32.const %s)) (i32.const %s))\n' \
    "$start" "$velocity" "$ticks" "$limit" "$expected" >>"$work/check.wast"
  wasmtime run --invoke "position($start, $velocity, $ticks, $limit)" "$component" |
    cmp - <(printf '%s\n' "$expected")
}
min=-2147483648
max=2147483647
boundary 8 3 -5 3 10
boundary 10 4 3 2 10
boundary 0 0 -7 6 7
boundary 4 4 "$min" 0 7
boundary "$max" "$max" "$min" "$max" "$max"
boundary "$max" 0 "$max" "$max" "$max"
boundary -1 -1 1 2 5
boundary -1 6 1 2 5
boundary -1 1 1 -1 5
boundary -1 0 0 0 0
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

reject() {
  local pattern=$1 status=0
  shift
  wasm-tools component "$@" >|"$work/out" 2>|"$work/err" || status=$?
  if [[ $status != 1 || -s $work/out ]] || ! grep -Eq "$pattern" "$work/err"; then
    cat "$work/err" >&2
    exit 1
  fi
}
reject 'dx:motion@0\.2\.0' embed --world dx:motion/simulation@0.2.0 "$wit" "$core"
reject 'unknown.*dx:motion@0\.1\.0' embed --world dx:motion/unknown@0.1.0 "$wit" "$core"
printf '(export/fn position [(x i32/T)] i32/T x)' >"$work/bad.dx"
./dx build --module "$work/bad.dx" -o "$work/wrong.wasm"
wasm-tools component embed --world "$world" "$wit" "$work/wrong.wasm" |
  reject 'type mismatch.*position' new -

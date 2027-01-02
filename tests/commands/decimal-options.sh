#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-decimal-options.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"

source_file="$repo/tests/fixtures/cli/in-range.dx"
check_range() {
  local status=0
  "$@" -h > help
  "$@" --help | cmp - help
  grep -Fxq 'Usage: in-range [OPTIONS] --min <DECIMAL>' help
  grep -Fq -- '-m, --min <DECIMAL> (required)' help
  grep -Fq -- '-M, --max <DECIMAL>' help
  "$@" --dx-complete --min -2 --ma > out
  printf '%s\0' --max | cmp - out
  "$@" --dx-complete -m - > out
  [[ ! -s out ]] || false

  printf '%s\n' -2 -1.20 -0 .125 5e2 > input
  "$@" -m-1.2 --max=1.25e-1 < input > out
  printf '%s\n' -1.20 -0 .125 | cmp - out
  "$@" --min +5E2 < input > out
  printf '5e2\n' | cmp - out

  "$@" < input > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq 'in-range: missing required option --min' err
  for bad in 1e- -1e309 NaN; do
    status=0
    "$@" --min "$bad" -m0 < input > out 2> err || status=$?
    [[ $status == 2 && ! -s out ]] || false
    grep -Fxq "in-range: invalid --min '$bad', expected a finite decimal" err
  done
  status=0
  "$@" -m1 -M0 < input > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  printf "%s\n" 'in-range: --max must be at least --min' "Try 'in-range --help' for usage." | cmp - err
  "$@" -m2 -M1 --help | cmp - help
  printf '1\n2\n3\n' | "$@" -m2 -M2 > out
  printf '2\n' | cmp - out
  status=0
  printf '1\noops\n2\n' | "$@" -m0 > out 2> err || status=$?
  [[ $status == 1 && $(cat out) == 1 ]] || false
  grep -Fxq 'in-range: expected one finite decimal per line' err
}

printf '3\n' | "$repo/dx" run "$source_file" -m 3 | grep -Fxq 3
"$repo/dx" build "$source_file" -o range.wasm
check_range wasmtime run range.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$source_file" --format native -o range
  check_range env -i PATH=/nonexistent ./range
fi

cat > repeated.dx <<'DX'
(import std/cli)
(import std/command)
(fn main [] unit/T
  (let values (cli/parse-as "limits" "Collect thresholds." (command/decimals "limit" "l" :required true))
    (cli/println (and (= (array/length values) 2)
      (f64/= (array/get values 0) (f64/literal 0.5))
      (f64/= (array/get values 1) (f64/literal -2))))))
DX
[[ $("$repo/dx" run repeated.dx -l.5 --limit=-2) == true ]] || false

# The decimal parser's rounding path uses f64.div.
# Integer-only commands should not retain that path through the shared argument scanner.
"$repo/dx" build repeated.dx --format wat -o decimal.wat
"$repo/dx" build "$repo/tests/fixtures/cli/repeat.dx" --format wat -o integer.wat
grep -Fq f64.div decimal.wat
if grep -Fq f64.div integer.wat; then
  echo "integer command retained the decimal parser" >&2
  exit 1
fi

check_scale() {
  local status=0
  "$@" --help > help
  grep -Fxq 'Usage: scale [OPTIONS] --value <DECIMAL>' help
  grep -Fxq '      Multiplier. (default: 0.5)' help
  "$@" --dx-complete --fa > out
  printf '%s\0' --factor | cmp - out
  "$@" -v3 -v-0 --value=1e-1 > out
  printf '%s\n' 1.5 -0 0.05 | cmp - out
  [[ $("$@" -f2 --factor=-1.5 -v4) == -6 ]] || false
  "$@" --factor=1e400 -v4 > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "scale: invalid --factor '1e400', expected a finite decimal" err
}
scale_source="$repo/tests/fixtures/cli/scale.dx"
check_scale "$repo/dx" run "$scale_source"
"$repo/dx" build "$scale_source" -o scale.wasm
check_scale wasmtime run scale.wasm
if [[ ${1-} == --native ]]; then
  "$repo/dx" build "$scale_source" --format native -o scale
  check_scale env -i PATH=/nonexistent ./scale
fi

# The formatter counts trailing zero bits for its exact decimal shortcut.
# A command that only reads decimals should omit the formatter.
"$repo/dx" build "$scale_source" --format wat -o scale.wat
grep -Fq i64.ctz scale.wat
if grep -Fq i64.ctz decimal.wat; then
  echo "decimal input alone retained the float formatter" >&2
  exit 1
fi

cat > positional.dx <<'DX'
(import std/cli)
(import std/command)
(import std/option)
(import std/text)

(fn show [(x f64/T) (y f64/T) (z (option/T f64/T)) (tail (array/T f64/T))] unit/T
  (cli/println (text/format x "," y "," (option/value-or z (f64/literal 0)) "," (array/length tail))))

(fn main [] unit/T
  (cli/parse-as "point" "Read coordinates."
    (command/combine4
      (command/required-decimal "x")
      (command/optional-decimal-or "y" (f64/literal 0.5) "Vertical coordinate.")
      (command/optional-decimal "z")
      (command/rest-decimals "extra")
      show)))
DX
"$repo/dx" build positional.dx -o point.wasm
wasmtime run point.wasm -h > help
grep -Fxq 'Usage: point [OPTIONS] <x> [y] [z] [extra...]' help
grep -Fxq '      Vertical coordinate. (default: 0.5)' help
[[ $(wasmtime run point.wasm -- -2.5) == '-2.5,0.5,0,0' ]] || false
[[ $("$repo/dx" run positional.dx -- -.5 2e1 -1 0 1) == '-0.5,20,-1,2' ]] || false
point_error() {
  local message=$1 status=0
  shift
  wasmtime run point.wasm "$@" > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -Fxq "point: $message" err
}
point_error 'missing argument <x>'
point_error "invalid x 'NaN', expected a finite decimal" NaN
point_error "invalid y '1e309', expected a finite decimal" 1 1e309
point_error "invalid extra '1e-', expected a finite decimal" 1 2 3 1e- 4

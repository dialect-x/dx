#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"

source_file="$repo/examples/in-range.dx"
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
  [[ ! -s out ]]

  printf '%s\n' -2 -1.20 -0 .125 5e2 > input
  "$@" -m-1.2 --max=1.25e-1 < input > out
  printf '%s\n' -1.20 -0 .125 | cmp - out
  "$@" --min +5E2 < input > out
  printf '5e2\n' | cmp - out

  "$@" < input > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fxq 'in-range: missing required option --min' err
  for bad in 1e- -1e309 NaN; do
    status=0
    "$@" --min "$bad" -m0 < input > out 2> err || status=$?
    [[ $status == 2 && ! -s out ]]
    grep -Fxq "in-range: invalid --min '$bad', expected a finite decimal" err
  done
  status=0
  "$@" -m1 -M0 < input > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fxq 'in-range: --max must be at least --min' err
  status=0
  printf '1\noops\n2\n' | "$@" -m0 > out 2> err || status=$?
  [[ $status == 1 && $(cat out) == 1 ]]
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
(fn main [] unit/T
  (let values (cli/parse-as "limits" "Collect thresholds." (cli/decimals "limit" "l" :required true))
    (cli/println (and (= (array/length values) 2)
      (f64/= (array/get values 0) (f64/literal 0.5))
      (f64/= (array/get values 1) (f64/literal -2))))))
DX
[[ $("$repo/dx" run repeated.dx -l.5 --limit=-2) == true ]]

# The decimal parser's rounding path uses f64.div. Integer-only commands
# should not retain that path through the shared argument scanner.
"$repo/dx" build repeated.dx --format wat -o decimal.wat
"$repo/dx" build "$repo/examples/repeat.dx" --format wat -o integer.wat
grep -Fq f64.div decimal.wat
if grep -Fq f64.div integer.wat; then
  echo "integer command retained the decimal parser" >&2
  exit 1
fi

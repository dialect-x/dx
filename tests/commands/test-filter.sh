#!/usr/bin/env bash
# Checks host imports after filtering saved and unsaved suites.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx filter tests.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$PWD/cache"
mkdir .input
file=.input/mixed.test.dx
pulse='(import/fn pulse "demo" "pulse" [i32/T] i32/T)'
mixed="$pulse"'
(test "one pure" (= 5 (+ 2 3)))
(test "one attached" (= (pulse 2) 3))'
missing='Missing test host function "demo" "pulse"'
type_error="3:32: argument 1 of 'pulse' expects i32/T, got bool/T"
invalid=${mixed/pulse 2/pulse true}
passed='1 passed, 0 failed, 0 file errors'
pure="ok $file · one pure"$'\n'"$passed"
check() {
  local expected=$1 stdout=$2 stderr=$3 status=0
  shift 3
  "$repo/dx" test "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat out err >&2; exit 1; fi
  if [[ $stdout ]]; then printf '%s\n' "$stdout" | cmp - out; else [[ ! -s out ]]; fi
  if [[ $stderr ]]; then printf '%s\n' "$stderr" | cmp - err; else [[ ! -s err ]]; fi
}
filter() {
  check "$1" "$2" "$3" --jobs 1 --filter "$4" "$file"
}
save() {
  printf '%s' "$1" >|"$file"
}
printf '%s' '(test "explicit only" true)' >ordinary_test.dx
save "$mixed"
filter 0 "$pure" '' pure
# Warm runs and editor requests must leave the saved listing intact.
records=(cache/dx-tests-v4/*.bin)
[[ ${#records[@]} == 1 && -f ${records[0]} ]]
record=${records[0]}
cp "$record" saved
touch -t 200001010000 "$record" saved
ln "$record" original
filter 0 "$pure" '' pure
[[ $record -ef original ]]
filter 0 "$pure" '' pure
filter 1 '' "$file: $missing" attached
filter 0 "$pure" '' pure
check 1 '' "$file: $missing" "$file"
check 0 "$file:2:18 one pure
$file:3:22 one attached" '' --list "$file"
filter 1 '' 'No tests match "absent"' absent

for label in '<stdin>' "$file"; do
  args=(-)
  path=$label
  if [[ $label == "$file" ]]; then args=(--stdin-file "$file"); path=$PWD/$file; fi
  printf '%s' "$mixed" | check 0 "ok $label · one pure
$passed" '' --filter pure "${args[@]}"
  printf '%s' "$mixed" | check 1 '' "$label: $missing" --filter attached "${args[@]}"
  printf '%s' "$invalid" | check 1 '' "$path:$type_error" --filter pure "${args[@]}"
done
printf '%s' "$mixed" | cmp - "$file"
[[ $record -ef original && ! $record -nt saved && ! saved -nt $record ]]
cmp saved "$record"

save "${mixed/+ 2 3/+ 2 4}"
filter 1 '0 passed, 1 failed, 0 file errors' "$file:2:18: FAIL one pure (returned false)
  (= 5 (+ 2 4))
  expected: 6
    actual: 5" pure
save "$invalid"
filter 1 '' "$file: mixed.test.dx:$type_error" pure
# Import resolution must happen before a guest can catch a trap.
save '(import/fn lanes "demo" "lanes" [] v128/T)
(test "vector" (try (do (lanes) true) (catch/all true)))
(test "other" true)'
filter 1 '' "$file: Missing test host function \"demo\" \"lanes\"" vector
filter 0 "ok $file · other
$passed" '' other
save "$pulse"'
(fn boot [] unit/T (do (pulse 7) ())) (start boot)
(test "pure" true) (test "other" true)'
filter 1 '' "$file: $missing" pure
save '(import/global seed "theme" "seed" i32/T) (test "reads" (= (global/get seed) 42))'
check 1 '' "$file: Missing test host global \"theme\" \"seed\"" "$file"
save "${mixed/\"demo\" \"pulse\"/\"wasi_snapshot_preview1\" \"missing\"}"
filter 0 "$pure" '' pure
filter 1 '' "$file: Missing test host function \"wasi_snapshot_preview1\" \"missing\"" attached

source='(import std/cli)'$'\n'"$mixed"
report=
for ((i=0; i<32; i++)); do
  source+=$'\n'"(test \"safe $i\" (= (array/length (cli/args)) 0))"
  report+="ok $file · safe $i"$'\n'
done
save "$source"
report+='32 passed, 0 failed, 0 file errors'
filter 0 "$report" '' safe
filter 0 "ok $file · safe 31
$passed" '' 'safe 31'
filter 1 '' "$file: $missing" attached
check 0 "$report" '' --jobs 3 --filter safe "$file" ordinary_test.dx

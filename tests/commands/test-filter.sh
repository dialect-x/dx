#!/usr/bin/env bash
# Checks host imports after filtering saved and unsaved suites.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/saved-listing.sh"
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
  if [[ $stdout ]]; then printf '%s\n' "$stdout" | cmp - out; else [[ ! -s out ]] || exit 1; fi
  if [[ $stderr ]]; then printf '%s\n' "$stderr" | cmp - err; else [[ ! -s err ]] || exit 1; fi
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
check_saved_listing --save
filter 0 "$pure" '' pure
check_saved_listing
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
check_saved_listing

# A link can select another library with the same filenames, imports, sizes and timestamps.
check_linked_suite() (
  local file="$PWD/current/bill.test.dx" directory amount name
  mkdir before after
  for directory in before after; do
    printf '%s\n' '(library "shop")' >"$directory/lib.dx"
    printf '%s\n' '(export/fn price [] i32/T 5)' >"$directory/quote.dx"
    if [[ $directory == before ]]; then amount=5 name=prior; else amount=7 name=later; fi
    printf '(import quote)\n(test "shared" (= (quote/price) %s))\n(test "%s" true)\n' "$amount" "$name" >"$directory/bill.test.dx"
  done
  touch -r before/bill.test.dx after/bill.test.dx
  ln -s before current
  check 0 "$file:2:16 shared
$file:3:15 prior" '' --list "$file"
  check 0 "ok $file · shared
ok $file · prior
2 passed, 0 failed, 0 file errors" '' "$file"
  rm current
  ln -s after current
  check 0 "$file:2:16 shared
$file:3:15 later" '' --list "$file"
  check 1 "ok $file · later
1 passed, 1 failed, 0 file errors" "$file:2:16: FAIL shared (returned false)
  (= (quote/price) 7)
  expected: 7
    actual: 5" "$file"
)
check_linked_suite

# Verify the physical entry and imports that occur only in an expanded example.
(
  mkdir marked
  cd marked
  export DX_CACHE_DIR="$PWD/cache"
  file=notes.test.dx
  printf '%s\n' '(export/fn answer [] bool/T true)' >neighbor.dx
  cat >"$file" <<'DX'
; @example
; ~~~dx
; (import neighbor)
; (test "inline" (neighbor/answer))
; ~~~
(fn ready [] bool/T true)
(test "normal" (ready))
DX
  touch -t 200101010000 "$file" neighbor.dx
  filter 0 "ok $file · inline
$passed" '' inline
  check_saved_listing --save
  if [[ -f saved ]]; then
    for input in "$file" neighbor.dx; do
      sum=$(sha256sum <"$input")
      LC_ALL=C grep -aFq "${sum%% *}" saved
    done
  fi
  check 0 "$file:4:18 inline
$file:7:16 normal" '' --list "$file"
  filter 0 "ok $file · inline
$passed" '' inline
  check_saved_listing
  sed 's/inline/edited/' "$file" >next
  touch -r "$file" next
  mv next "$file"
  filter 1 '' 'No tests match "inline"' inline
  check 0 "$file:4:18 edited" '' --list --filter edited "$file"
  printf '%s\n' '(export/fn absent [] bool/T true)' >|neighbor.dx
  touch -t 200101010000 neighbor.dx
  filter 1 '' "$file:4:19: unbound name 'neighbor/answer'" edited
)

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

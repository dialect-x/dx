#!/usr/bin/env bash
# Checks typed patch previews, writes and recovery from invalid source.
set -euo pipefail
source "$(dirname -- "$0")/replace-fixture.sh"
source "$(dirname -- "$0")/edit-fixture.sh"
"$repo/dx" check --compiler "$compiler" "$repo/tests/fixtures/select-bounded.dx"
folder=$(mktemp -d "$work/checked patch XXXXXX")
file=$folder/entry.dx
definition='(fn answer [] i32/T (dep/value))'
original=$'(import dep)\r\n'"$definition"$' ; original\r\n'
edited=$'(import dep)\r\n(fn answer [] bool/T (dep/enabled)) ; original\r\n'
printf %s "$original" >"$file"
printf %s '(fn value [] i32/T 42) (fn enabled [] bool/T true)' >"$folder/dep.dx"

# Verify the file after every invocation, including previews and rejected writes.
checked() {
  local code=$1 output=$2 contents=$3
  shift 3
  invoke "$code" "$output" /dev/null select --compiler "$compiler" --check "$@" "$file"
  printf %s "$contents" | cmp - "$file"
}

replace_fixture constant "$original" '(dep/value)' 42
checked 0 "$constant" "$original" --source '(replace (exact (dep/value)) 42 :expect 1)'
replace_fixture wrapped "$original" '(dep/value)' '(+ 1 (dep/value))'
checked 0 "$wrapped" "$original" --source '(rewrite (form dep/value) (+ 1 (:use)) :expect 1)'
sibling=$'(test "value" (= (answer) 42))\r\n'
splice="(splice (form fn answer) [${sibling}(:use)] :expect 1)"
tested=$'(import dep)\r\n'"$sibling$definition"$' ; original\r\n'
checked 0 "$tested" "$original" --source "$splice"
replace_fixture missing "$splice" '(= (answer) 42)' '(missing)'
checked 2 '' "$original" --write "$missing"
grep -Fq missing err
checked 0 "$file:2:1: $definition => $sibling$definition"$'\n' "$tested" --write "$splice"

printf %s "$original" >"$file"
mismatch='function result expects i32/T, got bool/T'
checked 2 '' "$original" --write '(rewrite (form dep/value) (= 42 (:use)))'
grep -Fq "$mismatch" err
# A failing second edit must prevent a valid first edit from being written.
remove='(remove (atom stale) :expect 1)'
checked 2 '' "$original" --write "(patch (replace (atom answer) renamed :expect 1) $remove)"
grep -Fq 'edit 2 expected 1 match, found 0' err
checked 2 '' "$original" --write "$remove"
grep -Fq 'edit 1 expected 1 match, found 0' err

change='(replace (atom dep/value) dep/enabled)'
for option in '' --write --source; do
  checked 2 '' "$original" ${option:+"$option"} "$change"
  grep -Fq "$file:2:" err
  grep -Fq "$mismatch" err
done
patch="(patch $change (replace (atom i32/T) bool/T))"
type_diff="$file:2:15: i32/T => bool/T"$'\n'
preview="$type_diff$file:2:22: dep/value => dep/enabled"$'\n'
checked 0 "$preview" "$original" "$patch"
checked 0 "$edited" "$original" --source "$patch"
counted='(patch (replace (atom dep/value) dep/enabled :expect 1) (replace (atom i32/T) bool/T :expect 1))'
checked 0 "$preview" "$edited" --workspace "$work" --write "$counted"

# Only the complete result needs to type-check.
replace_fixture broken "$original" dep/value dep/enabled
printf %s "$broken" >"$file"
checked 0 "$type_diff" "$edited" --write '(replace (atom i32/T) bool/T)'
checked 2 '' "$edited" '(atom answer)'
checked 2 '' "$edited" "$change" "$file"
checked 1 '' "$edited" --write "$change"
checked 2 '' "$edited" --write '(remove (form import))'
grep -Fq 'dep/enabled' err
inline='(patch (remove (form import)) (replace (form dep/enabled) true))'
expected=$'\r\n(fn answer [] bool/T true) ; original\r\n'
checked 0 "$expected" "$edited" --source "$inline"
removed="$file:1:1: (import dep) => <removed>"$'\n'"$file:2:22: (dep/enabled) => true"$'\n'
checked 0 "$removed" "$expected" --write "$inline"

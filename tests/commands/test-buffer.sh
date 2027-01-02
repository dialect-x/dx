#!/usr/bin/env bash
# Checks that an editor buffer uses the library layout without replacing saved inputs or test records.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/saved-listing.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx buffer tests.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$PWD/cache"
mkdir -p .input/app .input/provider
printf '%s' '(library "numbers" (expose math))' >.input/provider/lib.dx
printf '%s' '(export/fn two [] i32/T 2)' >.input/provider/math.dx
printf '%s' '(library "app" (depend n (path "../provider")))' >.input/app/lib.dx
printf '%s' '(export/fn three [] i32/T 3)' >.input/app/local.dx
file=.input/app/probe.test.dx
args=(--workspace .input --stdin-file "$file")
probe='(import local)
(import n/math)
(test "sum" (= (+ (math/two) (local/three)) 5))'
run() {
  local expected=$1 input=$2 status=0
  shift 2
  printf '%s' "$input" | "$repo/dx" test "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat out err >&2; exit 1; fi
  if (( !status )); then [[ ! -s err ]] || exit 1; fi
}
run 1 "$probe" --stdin-file "$file"
[[ ! -s out ]] || exit 1
printf '%s\n' '../provider/lib.dx: outside the granted directory' | cmp - err
run 1 "$probe" --workspace .input/provider --stdin-file "$file"
[[ ! -s out ]] || exit 1
printf 'Expected an entry inside the granted workspace\n' | cmp - err
run 0 "$probe" "${args[@]}"
printf 'ok %s · sum\n1 passed, 0 failed, 0 file errors\n' "$file" | cmp - out
[[ ! -e $file ]] || exit 1
records=("$DX_CACHE_DIR"/dx-tests-v4/*.bin)
[[ ! -e ${records[0]} ]] || exit 1

# Check the saved listing independently of the execution host's module cache.
printf '%s' '(test "saved" true)' >"$file"
run 0 '' --workspace .input "$file"
printf 'ok %s · saved\n1 passed, 0 failed, 0 file errors\n' "$file" | cmp - out
run 0 '' --workspace .input --list "$file"
printf '%s:1:15 saved\n' "$file" | cmp - out
check_saved_listing --save
run 0 "$probe" "${args[@]}" --list
printf '%s:3:13 sum\n' "$file" | cmp - out
run 1 "${probe/ 5)/ 6)}" "${args[@]}"
printf '0 passed, 1 failed, 0 file errors\n' | cmp - out
printf '%s\n' "$file:3:13: FAIL sum (returned false)" '  (= (+ (math/two) (local/three)) 6)' \
  '  expected: 6' '    actual: 5' | cmp - err
run 1 "${probe/math\/two/math/absent}" "${args[@]}"
[[ ! -s out ]] || exit 1
printf "%s:3:20: unbound name 'math/absent'\n" "$PWD/$file" | cmp - err
run 1 "$probe" --workspace .input/provider --stdin-file "$file" --list
[[ ! -s out ]] || exit 1
printf 'Expected an entry inside the granted workspace\n' | cmp - err
printf '%s' '(test "saved" true)' | cmp - "$file"
check_saved_listing
run 0 '' --workspace .input --list "$file"
printf '%s:1:15 saved\n' "$file" | cmp - out

# A dependency edit must bypass a saved listing even when the suite itself is unchanged.
run 1 '(export/fn two [] i32/T 2)' --workspace .input --list --stdin-import .input/provider/math.dx "$file"
[[ ! -s out ]] || exit 1
grep -Fq 'not an editable import' err
check_saved_listing

# Neither listing nor running a proposal may trust a saved result or fall back to the installed lock.
run 1 '' --workspace .input --list --candidate - "$file"
[[ ! -s out ]] || false
printf '%s\n' 'candidate lock: app/dx.lock: remove stale dx.lock after removing the last Git dependency' | cmp - err
run 1 $'\xff' --workspace .input --candidate - "$file"
[[ ! -s out ]] || false
printf '%s\n' 'candidate dx.lock: invalid UTF-8 at byte 0' | cmp - err
run 2 '' --candidate - "$file" --stdio
run 2 '' --candidate - "$file" --stdin-file "$file"
run 2 '' --candidate - "$file" --files0-from -
run 2 '' --candidate - "$file" .input/app
run 1 '' --workspace .input --candidate - "$file" "$file"
cmp /dev/null out
printf '%s\n' "$file: candidate lock: app/dx.lock: remove stale dx.lock after removing the last Git dependency" | cmp - err
check_saved_listing

# Resolve the parent before checking the grant and keep the final file unlinked.
ln -s ../provider .input/app/other
run 1 '' --workspace .input/app --list --candidate - .input/app/other/math.dx
cmp /dev/null out
printf '%s\n' '.input/app/other/math.dx: Expected an entry inside the granted workspace' | cmp - err
ln -s probe.test.dx .input/app/leaf.test.dx
run 1 '' --workspace .input --candidate - .input/app/leaf.test.dx
cmp /dev/null out
printf '%s\n' 'Cannot read entry: .input/app/leaf.test.dx' | cmp - err

# A candidate page can share a lock with a saved source file but cannot start discovery or follow a link.
page=.input/app/README.md
printf '%s\n' '```dx' '(test "page" true)' '```' >"$page"
run 2 '' --candidate - "$page" --markdown
run 2 '' --as-module --candidate - "$page"
run 2 '' --candidate - "$page" .input/app
run 1 $'\xff' --workspace .input --candidate - "$page" "$file"
cmp /dev/null out
grep -Fq 'candidate dx.lock: invalid UTF-8 at byte 0' err
run 2 '' --candidate - "$page" --stdin-file "$page"
run 1 $'\xff' --workspace .input --candidate - "$page"
cmp /dev/null out
grep -Fq 'candidate dx.lock: invalid UTF-8 at byte 0' err
cp "$page" .input/provider/README.md
run 1 '' --workspace .input/app --list --candidate - .input/app/other/README.md
cmp /dev/null out
printf '%s\n' '.input/app/other/README.md: Expected an entry inside the granted workspace' | cmp - err
ln -s README.md .input/app/link.md
run 1 '' --workspace .input --candidate - .input/app/link.md
cmp /dev/null out
printf '%s\n' 'Cannot read entry: .input/app/link.md' | cmp - err
check_saved_listing

# Test a transitive revision under the saved suite's library and keep both buffers independent.
mkdir -p 'nested project/shop'/{src,tests}
cd 'nested project'
printf '%s\n' '(library "shop" (source "src") (expose cost))' >shop/lib.dx
module=shop/src/price.dx
suite=./shop/tests/bill.test.dx
printf '%s\n' '(export/fn base [] i32/T 41)' >"$module"
printf '%s\n' '(import price)' '(export/fn total [] i32/T (+ 1 (price/base)))' >shop/src/cost.dx
printf '%s\n' '(import cost)' '(test "pay" (= (cost/total) 42))' '(test "pass" true)' >"$suite"
cp "$suite" original
saved=(--workspace . --find-library --filter pay)
changed=("${saved[@]}" --stdin-import "$module" "$suite")
success() {
  printf 'ok %s · pay\n1 passed, 0 failed, 0 file errors\n' "$suite" | cmp - out
}
run 0 '' "${saved[@]}" "$suite"
success
run 0 '(export/fn base [] i32/T (compile (+ 20 21)))' "${changed[@]}"
success
run 0 '(export/fn base [] i32/T 44)' "${changed[@]}" --list
printf '%s:2:13 pay\n' "$suite" | cmp - out
run 1 '(export/fn base [] i32/T 44)' "${changed[@]}"
printf '0 passed, 1 failed, 0 file errors\n' | cmp - out
printf '%s\n' "$suite:2:13: FAIL pay (returned false)" '  (= (cost/total) 42)' \
  '  expected: 42' '    actual: 45' | cmp - err
for mode in run list; do
  options=("${saved[@]}")
  if [[ $mode == list ]]; then options+=(--list); fi
  run 1 '(export/fn base [] i32/T true)' "${options[@]}" --stdin-import "$module" "$suite"
  [[ ! -s out ]] || exit 1
  printf '%s\n' "$PWD/$module:1:26: function result expects i32/T, got bool/T" | cmp - err
  run 1 $'\xff' "${options[@]}" --stdin-import "$module" "$suite"
  [[ ! -s out ]] || exit 1
  printf '%s\n' '<stdin>: invalid UTF-8' | cmp - err
  run 1 '(' "${options[@]}" --stdin-import shop/src/unrelated.dx "$suite"
  grep -Fq 'not an editable import' err
  run 2 '(' "${options[@]}" --stdin-import shop/tests/bill.test.dx "$suite"
  printf '%s\n' 'Use --stdin-file to replace the entry itself.' | cmp - err
done
run 0 '' "${saved[@]}" "$suite"
success
printf '%s\n' '(export/fn base [] i32/T 41)' | cmp - "$module"
cmp original "$suite"

# A failing documentation test must keep its physical location even in a CRLF module.
cat >examples <<'DX'
(import cost)
; Uses the saved discount.
; @example
; ```dx
; (test "pay example"
;   (= (cost/total) 42))
; ```
(export/fn amount [] i32/T (cost/total))
(test "pay ordinary" (> (amount) 0))
DX
while IFS= read -r line; do printf '%s\r\n' "$line"; done <examples >|"$suite"
cp "$suite" annotated
run 0 '(export/fn base [] i32/T 44)' "${changed[@]}" --list
printf '%s\n' "$suite:6:5 pay example" "$suite:9:22 pay ordinary" | cmp - out
run 1 '(export/fn base [] i32/T 44)' "${changed[@]}"
printf '%s\n' "ok $suite · pay ordinary" '1 passed, 1 failed, 0 file errors' | cmp - out
printf '%s\n' "$suite:6:5: FAIL pay example (returned false)" '  (= (cost/total) 42)' \
  '  expected: 42' '    actual: 45' | cmp - err
run 0 '(export/fn base [] i32/T 41)' "${changed[@]}"
grep -Fxq '2 passed, 0 failed, 0 file errors' out
cmp annotated "$suite"

# Directory discovery expands the same examples and keeps the physical line in a failure.
directory=("${saved[@]}" --stdin-import "$module" shop)
run 0 '(export/fn base [] i32/T 44)' "${directory[@]}" --list
printf '%s\n' "${suite#./}:6:5 pay example" "${suite#./}:9:22 pay ordinary" | cmp - out
run 1 '(export/fn base [] i32/T 44)' "${directory[@]}"
printf '%s\n' "ok ${suite#./} · pay ordinary" '1 passed, 1 failed, 0 file errors' | cmp - out
printf '%s\n' "${suite#./}:6:5: FAIL pay example (returned false)" '  (= (cost/total) 42)' \
  '  expected: 42' '    actual: 45' | cmp - err
cmp annotated "$suite"

# The named source comes from the editor while the dependency comes from disk.
input=$(sed 's/pay example/draft price/;s/(cost\/total) 42/(cost\/total) 43/' annotated)
run 0 "$input" --workspace . --find-library --list --stdin-file "$suite"
printf '%s\n' "$suite:6:5 draft price" "$suite:9:22 pay ordinary" | cmp - out
run 1 "$input" --workspace . --find-library --filter draft --stdin-file "$suite"
printf '%s\n' '0 passed, 1 failed, 0 file errors' | cmp - out
printf '%s\n' "$suite:6:5: FAIL draft price (returned false)" '  (= (cost/total) 43)' \
  '  expected: 43' '    actual: 42' | cmp - err
cmp annotated "$suite"

# A library module keeps its own namespace for saved tests, a draft and a replacement import.
items=shop/src/items.dx
cat >"$items" <<'DX'
(import price)
(export/fn select [] i32/T 1)
(fn amount [] i32/T (+ 1 (price/base)))
(test "total" (= (amount) 42))
DX
named=(--workspace . --as-module)
run 0 '' "${named[@]}" --list "$items"
printf '%s:4:15 total\n' "$items" | cmp - out
run 0 '' "${named[@]}" "$items"
printf 'ok %s · total\n1 passed, 0 failed, 0 file errors\n' "$items" | cmp - out

# An ordinary entry cannot reuse the module’s listing or compiled suite.
for option in --list --; do
  run 1 '' --workspace . --find-library "$option" "$items"
  grep -Fq "'select' is reserved" err
done
draft=$(sed 's/"total"/"draft"/;s/(amount) 42/(amount) 43/' "$items")
run 0 "$draft" "${named[@]}" --list --stdin-file "$items"
printf '%s:4:15 draft\n' "$items" | cmp - out
run 1 "$draft" "${named[@]}" --stdin-file "$items"
grep -Fxq "$items:4:15: FAIL draft (returned false)" err
run 1 '(export/fn base [] i32/T 42)' "${named[@]}" --stdin-import "$module" "$items"
grep -Fxq '    actual: 43' err
run 0 '' "${named[@]}" "$items"
grep -Fxq "ok $items · total" out
run 1 '' "${named[@]}" "$suite"
grep -Fq 'expected a local .dx module under shop/src' err
run 2 '' --as-module --find-library "$items"
run 2 '' --as-module --stdin-file note.md
run 2 '' --as-module shop

# The example reader must leave malformed source for the compiler's byte diagnostic.
printf '; @example\n\377' >|"$suite"
run 1 '(export/fn base [] i32/T 41)' "${changed[@]}" --list
printf '%s\n' 'shop/tests/bill.test.dx: invalid UTF-8 at byte 11' | cmp - err
run 1 '(export/fn base [] i32/T 41)' "${changed[@]}"
printf '%s\n' 'shop/tests/bill.test.dx: invalid UTF-8 at byte 11' | cmp - err

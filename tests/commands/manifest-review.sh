#!/usr/bin/env bash
set -eu -o pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tests/commands/git-fixture.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/dx manifest review XXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/project"/{a/{app,bridge},b/{proposal,bridge}}
cd "$work/project"
proposal=b/proposal
suite=a/app/price.test.dx
mkdir a/app/notes
page=a/app/notes/prices.md

# Both plausible base directories have working libraries with different prices.
price() {
  printf '(library "%s" (expose quote))\n' "$2" > "$1/lib.dx"
  printf '(export/fn amount [] i32/T %s) ; Returns the price.\n' "$3" > "$1/quote.dx"
}
price a original 1
price b replacement 4
price b/bridge decoy 3
printf '(library "bridge" (expose quote) (depend fees (path "../../a")))\n' > a/bridge/lib.dx
cat > a/bridge/quote.dx <<'DX'
(import fees/quote :as base)
(export/fn amount [] i32/T (+ 10 (base/amount))) ; Adds ten to the original price.
(export/fn delivery [] i32/T 2) ; Returns the delivery fee.
DX
printf '(library "shop" (depend fees (path "../../a")))\n' > a/app/lib.dx
cp a/app/lib.dx ../accepted
cat > "$suite" <<'DX'
(import fees/quote)
(test "original" (= (quote/amount) 1))
(test "first" (= (quote/amount) 4))
(test "second" (= (quote/amount) 11))
DX
cat > "$page" <<'DOC'
```dx
(import fees/quote)
(test "amount" (> (quote/amount) 0))
```

```dx
(import fees/quote)
(test "delivery" (= (quote/delivery) 2))
```
DOC
printf '(import fees/quote)\n(export/fn total [] i32/T (compile (+ (quote/amount) (quote/delivery)))) ; Returns the total.\n' > a/app/total.dx

# Reuse one proposal path and repeat the second review with a fresh cache.
expect_price() {
  check 0 test --workspace . --filter "$1" "${@:2}" "$suite"
  grep -Fq "$suite · $1" ../out
  grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
}
expect_price original
printf '(library "shop" (depend fees (path "../../b/../b")))\n' > "$proposal/lib.dx"
expect_price first --candidate "$proposal"
printf '(library "shop" (depend fees (path "../bridge")))\n' > "$proposal/lib.dx"
expect_price second --candidate "$proposal"
expect_price original
(
  export DX_CACHE_DIR="$work/other-cache"
  expect_price second --candidate "$proposal"
  expect_price original
)
check 0 test --workspace . --list --filter second --candidate "$proposal" "$suite"
grep -Fxq "$suite:4:16 second" ../out
# One discovered suite must run as source even when the proposal includes a page.
check 0 test --jobs 2 --workspace . --candidate "$proposal" --filter second a/app
grep -Fxq "ok $suite · second" ../out
grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
check 0 test --candidate "$proposal" --list --workspace . --filter second a/app/
grep -Fxq "$suite:4:16 second" ../out
check 2 test --candidate "$proposal" a/app "$suite"
check 2 test --workspace . --candidate "$proposal" --workspace . a/app
check 2 test --candidate "$proposal" --as-module a/app
check 2 test --candidate "$proposal" --watch a/app
check 1 test --workspace b --candidate "$proposal" a/app
grep -Fq 'Expected the project inside the workspace' ../err
check 1 test --workspace . --candidate "$proposal" a/app/notes
grep -Fq 'Expected a project with lib.dx' ../err

mv "$suite" ../saved
check 1 test --workspace . --candidate "$proposal" a/app
grep -Fxq 'No tests found' ../err
mv ../saved "$suite"

# Skip unrelated libraries, including a broken suite behind a linked manifest.
mkdir -p a/app/{child,other,"more tests"}
echo '(library "child")' > a/app/child/lib.dx
ln -s ../child/lib.dx a/app/other/lib.dx
for nested in child other; do
  echo '(test "invalid" false)' >"a/app/$nested/broken.test.dx"
  echo '(test "invalid"' >"a/app/$nested/invalid.dx"
  cp "$page" "a/app/$nested/page.md"
done
extra='a/app/more tests/saved.test.dx'
printf '%s\n' '(import fees/quote)' '(test "second inside" (= (quote/amount) 11))' > "$extra"
printf '%s\n' '(import fees/quote)' '(test "second inline" (= (quote/delivery) 2))' > a/app/inline.dx
# A buffer can fix one caller while another unopened module still uses the wrong API.
mkdir a/app/_build
echo '(' > a/app/_build/generated.dx
echo '(fn stale [] i32/T true)' >a/app/old.dx
echo '(fn broken [] i32/T "wrong")' >a/app/broken.dx
edit='(import fees/quote) (fn cost [] i32/T (quote/delivery))'
check 1 check --workspace . --all --candidate "$proposal" --stdin-file a/app/old.dx a/app <<<"$edit"
grep -Fq 'a/app/broken.dx:' ../err
grep -Fxq '6 checked, 1 error, 0 skipped' ../err
if grep -Eq '(old|invalid|generated)\.dx:' ../err; then exit 1; fi
rm a/app/broken.dx
check 0 check --candidate "$proposal" --all --workspace . --stdin-file a/app/old.dx a/app <<<"$edit"
grep -Fxq '5 checked, 0 errors, 0 skipped' ../out
check 1 check --all --workspace . --candidate "$proposal" a/app
grep -Fq 'a/app/old.dx:' ../err
rm a/app/old.dx
check 0 check --workspace . --all --candidate "$proposal" a/app
grep -Fxq '4 checked, 0 errors, 0 skipped' ../out
check 0 check --all --workspace . --stdin-file a/app/new.dx --candidate "$proposal" a/app <<<"$edit"
grep -Fxq '5 checked, 0 errors, 0 skipped' ../out
[[ ! -e a/app/new.dx ]] || false
for excluded in a/app/lib.dx a/app/child/entry.dx a/app/other/entry.dx a/app/_build/new.dx a/quote.dx; do
  check 1 check --workspace . --all --candidate "$proposal" --stdin-file "$excluded" a/app <<<"$edit"
  grep -Fq 'expected a source in the selected project' ../err
done
check 2 check --all --candidate "$proposal" --stdio a/app
check 2 check --all --candidate "$proposal" --candidate "$proposal" a/app
check 2 check --all --candidate - --stdin-file a/app/new.dx a/app
check 1 check --all --candidate "$proposal" a/app/notes
grep -Fq 'readable lib.dx in the project directory' ../err
cmp a/app/lib.dx ../accepted
rm a/app/_build/generated.dx
rmdir a/app/_build

check 0 test --workspace . --find-library --list --filter second --candidate "$proposal" "$extra" "$suite"
cp ../out ../two-suites
check 0 test --jobs 2 --candidate "$proposal" --workspace . --list --filter second a/app
cmp ../two-suites ../out
check 0 test a/app --list --filter second --candidate "$proposal" --workspace .
cmp ../two-suites ../out
check 0 test --workspace . --candidate "$proposal" --jobs 2 --filter second a/app
grep -Fxq "ok $extra · second inside" ../out
grep -Fxq '2 passed, 0 failed, 0 file errors' ../out
check 0 test --inline --candidate "$proposal" --workspace . --filter second a/app
grep -Fxq '3 passed, 0 failed, 0 file errors' ../out
check 0 test --markdown --candidate "$proposal" --workspace . a/app
grep -Fxq '2 passed, 0 failed, 0 file errors' ../out
check 1 test --workspace . --candidate "$proposal" --filter original a/app
grep -Fq 'FAIL original' ../err
cmp a/app/lib.dx ../accepted
expect_price original
check 1 check --workspace . a/app/total.dx
grep -Fq delivery ../err
check 0 check --workspace . --candidate "$proposal" a/app/total.dx
check 1 check --workspace . a/app/total.dx
grep -Fq delivery ../err

# A module built for review must use the proposed exports and leave the normal output alone.
printf 'accepted\n' > a/app/total.wasm
check 0 build --workspace . --module --candidate "$proposal" a/app/total.dx
cp ../out ../preview.wasm
printf 'accepted\n' | cmp - a/app/total.wasm
check 2 build --workspace . --module --candidate "$proposal" a/app/total.dx -o a/app/total.wasm
grep -Fq 'new output path' ../err
printf 'accepted\n' | cmp - a/app/total.wasm
check 2 build --workspace . --module --candidate "$proposal" a/app/total.dx -o a/app/dx.lock
check 0 build --workspace . --find-library --module --candidate "$proposal" a/app/total.dx --format wat
grep -Fq '(export "total"' ../out
grep -Fq 'i32.const 13' ../out
check 1 build --workspace . --module a/app/total.dx -o -
grep -Fq delivery ../err

# Change both the caller and its graph without saving either input.
draft=../edited
replacement=(--candidate "$proposal" --stdin-file a/app/total.dx)
cp a/app/total.dx ../saved-total
printf '%s\n' '(import fees/quote)' '(export/fn draft [] i32/T (compile (+ 100 (quote/delivery))))' > "$draft"
check 0 check --workspace . "${replacement[@]}" < "$draft"
cmp /dev/null ../out
check 0 build --workspace . --module "${replacement[@]}" --format wat < "$draft"
grep -Fq '(export "draft"' ../out
grep -Fq 'i32.const 102' ../out
check 2 build --workspace . --module "${replacement[@]}" -o a/app/total.wasm < "$draft"
printf 'accepted\n' | cmp - a/app/total.wasm
check 1 check --workspace . --stdin-file a/app/total.dx < "$draft"
grep -Fq delivery ../err
printf '(fn broken [] i32/T true)\n' > ../broken
check 1 check --workspace . "${replacement[@]}" < ../broken
grep -Fq 'a/app/total.dx:1:' ../err
check 1 build --workspace . --module "${replacement[@]}" -o ../broken.wasm < ../broken
grep -Fq 'a/app/total.dx:1:' ../err
[[ ! -e ../broken.wasm ]] || exit 1
cmp ../saved-total a/app/total.dx

# A different result type on each side identifies all four choices of source and graph.
printf '%s\n' '(export/fn value [] bool/T true) ; Reports availability.' >> a/quote.dx
printf '%s\n' '(export/fn value [] i32/T 7) ; Reports the new amount.' >> a/bridge/quote.dx
probe=a/app/notes/draft.test.dx
printf '%s\n' '(import fees/quote)' '(test "saved" (quote/value))' > "$probe"
printf '%s\n' '(import fees/quote)' '(test "revised" (= (quote/value) 8))' > ../draft-test
review=(--workspace . --find-library)
trial=(--candidate "$proposal" --stdin-file "$probe")
check 0 test --candidate "$proposal" --list --find-library --workspace . --stdin-file "$probe" < ../draft-test
cp ../out ../listing
check 0 test "${review[@]}" --list "${trial[@]}" < ../draft-test
cmp ../listing ../out
printf '%s:2:17 revised\n' "$probe" | cmp - ../out
check 1 test "${review[@]}" "${trial[@]}" < ../draft-test
grep -Fq "$probe:2:17: FAIL revised" ../err
grep -Fq 'actual: 7' ../err
grep -Fxq '0 passed, 1 failed, 0 file errors' ../out
check 1 test "${review[@]}" --list "${trial[@]}" < "$probe"
grep -Fq 'test expects bool/T, got i32/T' ../err
check 1 test "${review[@]}" --stdin-file "$probe" < ../draft-test
grep -Fq 'expects i32/T, got bool/T' ../err
check 0 test "${review[@]}" "$probe"
grep -Fxq "ok $probe · saved" ../out
for mode in check build test; do
  check 2 "$mode" --candidate - --stdin-file "$probe" < ../draft-test
  check 2 "$mode" --candidate "$proposal/lib.dx" --stdin-file "$probe" < ../draft-test
done
check 2 test --candidate "$proposal" --stdin-file "$page" < "$page"
check 2 test --candidate "$proposal" --stdin-file "$probe" "$suite" < ../draft-test

# Both edges named fees belong to the proposed graph even though neither project uses Git.
check 0 deps --workspace . --json a/app
cp ../out ../current-graph
check 0 deps --workspace . --json --candidate "$proposal" a/app
grep -Fq '"manifest":"../bridge/lib.dx"' ../out
grep -Fq '"fees":"bridge"' ../out
grep -Fq '"fees":"original"' ../out
cp ../out ../new-graph
check 0 deps --workspace . --candidate "$proposal" a/app
grep -Fq '(depend "fees" "bridge")' ../out
check 0 deps --workspace . --json a/app
cmp ../out ../current-graph

# Help must read the proposed dependency even when neither graph needs a lock.
"$repo/dx" help --library a/app --dependency fees --candidate "$proposal" --workspace . --search delivery > ../catalog
grep -Fq 'delivery' ../catalog
"$repo/dx" help --library a/app --dependency fees --workspace . > ../live-catalog
if grep -Fq delivery ../live-catalog; then exit 1; fi

# The second fence needs a proposed export while the module example works under both graphs.
cat > a/app/offer.dx <<'DX'
(import fees/quote)

; Returns the quoted amount.
; @example
; ~~~dx
; (test "offer is positive" (> (price) 0))
; ~~~
(export/fn price [] i32/T (quote/amount))
DX
offer=a/app/offer.dx
mixed=(--workspace . --find-library)
check 1 test "${mixed[@]}" "$offer" "$page"
grep -Fxq "$page:8:22: unbound name 'quote/delivery'" ../err
grep -Fxq '2 passed, 0 failed, 1 file error' ../out
cp ../out ../accepted-tests
cp ../err ../accepted-error
check 0 test "${mixed[@]}" --jobs 2 --candidate "$proposal" "$offer" "$page"
grep -Fxq "ok $offer · offer is positive" ../out
grep -Fxq '3 passed, 0 failed, 0 file errors' ../out
cp ../out ../proposed-tests
check 0 test "${mixed[@]}" --list --candidate "$proposal" "$page" "$offer"
printf '%s\n' "$page:3:16 amount" "$page:8:18 delivery" "$offer:6:29 offer is positive" | cmp - ../out
check 0 test "${mixed[@]}" --list --filter delivery --candidate "$proposal" "$offer" "$page"
printf '%s\n' "$page:8:18 delivery" | cmp - ../out
check 0 test "${mixed[@]}" --filter positive --candidate "$proposal" "$offer" "$page"
grep -Fxq '1 passed, 0 failed, 0 file errors' ../out
check 1 test "${mixed[@]}" --list --filter absent --candidate "$proposal" "$offer" "$page"
grep -Fxq 'No tests match "absent"' ../err
cmp /dev/null ../out
check 1 test "${mixed[@]}" "$offer" "$page"
cmp ../out ../accepted-tests
cmp ../err ../accepted-error
check 2 test "${mixed[@]}" --candidate "$proposal" "$offer" a/app/notes
check 2 test --workspace . --as-module --candidate "$proposal" "$offer" "$page"
check 2 test --candidate "$proposal" "$offer" --stdin-file "$offer"

# The nearest library owns both fences and each worker receives the same proposed files.
check 0 test --workspace . --find-library --list --candidate "$proposal" "$page"
grep -Fq "$page:3:" ../out
grep -Fq "$page:8:" ../out
check 0 test --workspace . --find-library --jobs 2 --candidate "$proposal" "$page"
grep -Fxq '2 passed, 0 failed, 0 file errors' ../out
check 1 test --workspace . --find-library "$page"
grep -Fq delivery ../err

# An empty lock is stale when there are no Git requests.
printf '%s\n' '{"version":2,"roots":{},"libraries":{}}' > "$proposal/dx.lock"
check 1 test --workspace . --candidate "$proposal" "$suite"
grep -Fq 'remove stale dx.lock' ../err
check 1 test "${review[@]}" --list "${trial[@]}" < ../draft-test
grep -Fq 'remove stale dx.lock' ../err
check 1 check --workspace . "${replacement[@]}" < "$draft"
grep -Fq 'remove stale dx.lock' ../err
check 1 build --workspace . --module --candidate "$proposal" a/app/total.dx -o ../invalid.wasm
grep -Fq 'remove stale dx.lock' ../err
[[ ! -e ../invalid.wasm ]] || false
cmp /dev/null ../out
check 1 deps --workspace . --json --candidate "$proposal" a/app
grep -Fq 'remove stale dx.lock' ../err
cmp /dev/null ../out
cmp a/app/lib.dx ../accepted
[[ ! -e a/app/dx.lock ]] || false

# Applying only the new manifest must yield the identical graph.
cp "$proposal/lib.dx" a/app/lib.dx
check 0 deps --workspace . --json a/app
cmp ../out ../new-graph
check 0 build --workspace . --module a/app/total.dx -o -
cmp ../out ../preview.wasm
check 0 test "${mixed[@]}" "$offer" "$page"
cmp ../out ../proposed-tests

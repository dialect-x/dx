#!/usr/bin/env bash
# Compares saved suite selection on fresh and verified input graphs.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx affected.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$PWD/cache"
mkdir -p 'two λ' app/view target

# A transitive caller and a deliberately failing neighbor live under the same grant.
cd 'two λ'
printf '%s\n' '(export/fn value [] i32/T 8)' > value.dx
printf '%s\n' '(import value)' '(export/fn ready [] bool/T (= (value/value) 8))' > helper.dx
printf '%s\n' '(import helper)' '(test "first" (helper/ready))' > a.test.dx
printf '%s\n' '(import value)' '(test "second" (= (value/value) 8))' > b.test.dx
printf '%s\n' '(test "other" false)' > c.test.dx
cd ..
ln -s 'two λ' link
run_selected() {
  local expected=$1 status=0
  shift
  "$repo/dx" test "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat out err >&2; exit 1; fi
  if [[ $expected == 0 && -s err && ${1-} != --explain ]]; then cat err >&2; exit 1; fi
}
affected=(--affected 'two λ/value.dx')
printf '%s\n' 'ok two λ/a.test.dx · first' 'ok two λ/b.test.dx · second' \
  '2 passed, 0 failed, 0 file errors' > expected
printf '%s\n' 'two λ/a.test.dx: input two λ/helper.dx' 'two λ/b.test.dx: input link/value.dx' > reasons
for pass in cold warm; do
  run_selected 0 --explain --affected link/value.dx --affected 'two λ/helper.dx' "${affected[@]}" 'two λ'
  cmp expected out
  cmp reasons err
  run_selected 0 --explain --list --affected link/value.dx --filter second 'two λ'
  printf '%s\n' 'two λ/b.test.dx:2:16 second' | cmp - out
  tail -1 reasons | cmp - err
  run_selected 0 "${affected[@]}" 'two λ'
  cmp expected out
  run_selected 0 --list --affected link/value.dx --filter first 'two λ'
  printf '%s\n' 'two λ/a.test.dx:2:15 first' | cmp - out
  run_selected 0 --jobs 1 --affected 'two λ/./helper.dx' "${affected[@]}" 'two λ'
  cmp expected out
  run_selected 1 'two λ'
  grep -Fq 'FAIL other' err
  grep -Fxq '2 passed, 1 failed, 0 file errors' out
done
printf '%s\0' 'two λ/c.test.dx' 'two λ/b.test.dx' 'two λ/a.test.dx' > paths
run_selected 0 --files0-from - --list "${affected[@]}" <paths
printf '%s\n' 'two λ/b.test.dx:2:16 second' 'two λ/a.test.dx:2:15 first' | cmp - out
# Changed files and suite roots have independent order and at most one can use stdin.
printf '%s\0' link/value.dx 'two λ/helper.dx' 'two λ/value.dx' > 'changed inputs'
run_selected 0 --explain --affected0-from - 'two λ' <'changed inputs'
cmp expected out
cmp reasons err
run_selected 0 --explain --affected0-from 'changed inputs' --files0-from - --list <paths
printf '%s\n' 'two λ/b.test.dx:2:16 second' 'two λ/a.test.dx:2:15 first' | cmp - out
printf '%s\n' 'two λ/b.test.dx: input link/value.dx' 'two λ/a.test.dx: input two λ/helper.dx' | cmp - err
run_selected 0 --explain --affected 'two λ/value.dx' --affected0-from - --affected link/helper.dx --files0-from paths <'changed inputs'
printf '%s\n' 'two λ/b.test.dx: input two λ/value.dx' 'two λ/a.test.dx: input two λ/helper.dx' | cmp - err
run_selected 0 --affected0-from - --affected link/value.dx 'two λ' </dev/null
cmp expected out
run_selected 1 --affected0-from - 'two λ' </dev/null
[[ ! -s out ]] || false
printf '%s\n' 'No tests found' | cmp - err
run_selected 1 --explain --affected0-from - --list --filter first 'two λ' </dev/null
[[ ! -s out ]] || false
printf '%s\n' 'No tests match "first"' | cmp - err
printf 'link/value.dx\0incomplete' > partial
run_selected 1 --affected0-from partial 'two λ'
[[ ! -s out ]] || false
printf '%s\n' 'Expected a NUL byte after the last changed input path.' | cmp - err
printf 'link/value.dx\0\0' > empty-field
run_selected 1 --affected0-from - 'two λ' <empty-field
[[ ! -s out ]] || false
printf '%s\n' 'Empty changed input path in --affected0-from input.' | cmp - err
run_selected 1 --affected0-from 'two λ'
grep -Fq 'Expected a regular changed input path list' err
for arg in --files0-from --affected0-from; do
  run_selected 2 --affected0-from - "$arg" - <'changed inputs'
  grep -Fq 'Usage: dx test' err
done
run_selected 2 --stdin-file suite.dx --affected0-from - </dev/null
grep -Fq 'Usage: dx test' err
run_selected 2 --affected0-from 'changed inputs' --markdown
grep -Fq 'Usage: dx test' err

run_selected 0 --affected 'two λ/a.test.dx' 'two λ/a.test.dx'
grep -Fxq '1 passed, 0 failed, 0 file errors' out
run_selected 1 --explain --affected 'two λ/c.test.dx' 'two λ'
grep -Fxq 'two λ/c.test.dx: input two λ/c.test.dx' err
grep -Fq 'FAIL other' err
grep -Fxq '0 passed, 1 failed, 0 file errors' out
run_selected 1 --affected 'two λ/value.dx' 'two λ/c.test.dx'
[[ ! -s out ]] || false
printf '%s\n' 'No tests found' | cmp - err
run_selected 1 --affected 'two λ' --list
grep -Fq 'Expected a test input path' err
run_selected 2 --explain 'two λ'
grep -Fq 'Usage: dx test' err
run_selected 2 --affected 'two λ/value.dx' --stdin-file 'two λ/a.test.dx' </dev/null
grep -Fq 'Usage: dx test' err

# One draft should override both a warm saved graph and a broken or missing module on disk.
draft=(--stdin-import link/value.dx 'two λ')
cp 'two λ/value.dx' proposal
printf '%s\n' '(export/fn value [] i32/T 9)' > different
for records in dx-tests-v4 dx-test-v1 portable/dx-test-v1; do
  if [[ -d $DX_CACHE_DIR/$records ]]; then
    mkdir -p "saved/$records"
    cp -R "$DX_CACHE_DIR/$records/." "saved/$records/"
  fi
done
run_selected 1 --jobs 2 "${draft[@]}" <different
grep -Fxq '0 passed, 2 failed, 0 file errors' out
grep -Fq 'FAIL first' err
grep -Fq 'FAIL second' err
grep -Fq 'actual: 9' err
cmp proposal 'two λ/value.dx'
printf '(\n' >|'two λ/value.dx'
run_selected 0 --explain --list --filter first "${draft[@]}" <proposal
printf '%s\n' 'two λ/a.test.dx:2:15 first' | cmp - out
printf '%s\n' 'two λ/a.test.dx: input link/value.dx' | cmp - err
run_selected 0 --jobs 2 "${draft[@]}" <proposal
cmp expected out
printf '(\n' | cmp - 'two λ/value.dx'
mv 'two λ/value.dx' broken
run_selected 0 "${draft[@]}" <proposal
cmp expected out
[[ ! -e 'two λ/value.dx' ]] || false
run_selected 1 --list "${draft[@]}" <broken
grep -Fq 'value.dx:1:1: unclosed delimiter' err
[[ ! -s out ]] || false
cp proposal 'two λ/value.dx'
run_selected 1 --stdin-import 'two λ/a.test.dx' 'two λ' <proposal
printf '%s\n' 'No tests found' | cmp - err
run_selected 1 --stdin-import 'two λ/unknown.dx' 'two λ' --filter first <proposal
grep -Fq 'No tests match' err
run_selected 1 --workspace app "${draft[@]}" <proposal
grep -Fq 'inside the workspace' err
for flag in --as-module --markdown --stdio 'two λ'; do
  run_selected 2 "${draft[@]}" "$flag" <proposal
done
run_selected 2 "${draft[@]}" --affected 'two λ/value.dx' <proposal
run_selected 2 "${draft[@]}" --affected0-from - <proposal
run_selected 2 "${draft[@]}" --stdin-import link/value.dx 'two λ' <proposal
for records in dx-tests-v4 dx-test-v1 portable/dx-test-v1; do
  if [[ -d saved/$records ]]; then diff -r "saved/$records" "$DX_CACHE_DIR/$records"
  else [[ ! -d $DX_CACHE_DIR/$records ]]
  fi
done
run_selected 0 "${affected[@]}" 'two λ'
cmp expected out

# An import edge can disappear without changing the entry or the requested input.
cp 'two λ/helper.dx' original
printf '%s\n' '(export/fn ready [] bool/T true)' >|'two λ/helper.dx'
run_selected 0 "${affected[@]}" 'two λ'
printf '%s\n' 'ok two λ/b.test.dx · second' '1 passed, 0 failed, 0 file errors' | cmp - out
mv original 'two λ/helper.dx'
run_selected 0 "${affected[@]}" 'two λ'
cmp expected out

# Adding just a manifest can turn an unrelated suite into a caller.
printf '%s\n' '(library "target" (expose word))' > target/lib.dx
printf '%s\n' '(export/fn value [] i32/T 8)' > target/word.dx
printf '%s\n' '(export/fn value [] i32/T 7)' > app/view/word.dx
printf '%s\n' '(import view/word)' '(test "shadowed" (= (word/value) 8))' > app/shadow.test.dx
cp -R app lazy
run_selected 0 --workspace . --list app
run_selected 1 --workspace . --list --affected target/word.dx app lazy
[[ ! -s out ]] || false
printf '%s\n' 'No tests found' | cmp - err
# A complete listing keeps its table while the other suite only records its inputs.
# Match bytes because records start with a binary digest that is invalid UTF-8.
if [[ -d $DX_CACHE_DIR/dx-tests-v4 ]]; then
  saved=0 partial=0
  for record in "$DX_CACHE_DIR"/dx-tests-v4/*.bin; do
    if LC_ALL=C grep -aFq '/app/shadow.test.dx"' "$record"; then
      LC_ALL=C grep -aFq '"tests":[' "$record"
      saved=1
    elif LC_ALL=C grep -aFq '/lazy/shadow.test.dx"' "$record"; then
      if LC_ALL=C grep -aFq '"tests":' "$record"; then exit 1; fi
      partial=1
    fi
  done
  (( saved && partial )) || exit 1
fi
printf '%s\n' '(library "changed" (depend view (path "../target")))' > app/lib.dx
cp app/lib.dx lazy/lib.dx
run_selected 0 --workspace . --list --affected target/word.dx lazy app
printf '%s\n' 'lazy/shadow.test.dx:2:18 shadowed' 'app/shadow.test.dx:2:18 shadowed' | cmp - out
run_selected 0 --workspace . --affected target/word.dx app
printf '%s\n' 'ok app/shadow.test.dx · shadowed' '1 passed, 0 failed, 0 file errors' | cmp - out
run_selected 1 --workspace . --stdin-import target/word.dx app <different
grep -Fq 'actual: 9' err
run_selected 0 --workspace . --find-library --stdin-import target/word.dx app <proposal
printf '%s\n' 'ok app/shadow.test.dx · shadowed' '1 passed, 0 failed, 0 file errors' | cmp - out
run_selected 0 --workspace . --affected app/dx.lock --list app
printf '%s\n' 'app/shadow.test.dx:2:18 shadowed' | cmp - out

# A cold miss can skip checking a neighbor, but an ordinary run must still report its error.
mkdir cold
printf '%s\n' '(test "unrelated" (missing))' > cold/unrelated.test.dx
printf '%s\n' '(test "chosen" true)' > cold/chosen.test.dx
run_selected 0 --affected cold/chosen.test.dx cold
printf '%s\n' 'ok cold/chosen.test.dx · chosen' '1 passed, 0 failed, 0 file errors' | cmp - out
run_selected 1 --list cold
grep -Fq "unbound name 'missing'" err

# Recover names in order when only some records survive in a parallel listing.
mkdir batch
printf '%s\n' '(library "batch")' > batch/lib.dx
cp 'two λ/value.dx' batch/value.dx
for (( i=0; i<35; ++i )); do
  number=$(printf '%02d' "$i")
  if (( i % 17 == 0 )); then
    printf '%s\n' '(import value)' "(test \"batch-$number\" (= (value/value) 8))" > "batch/$number.test.dx"
  else
    printf '%s\n' "(test \"else-$number\" false)" > "batch/$number.test.dx"
  fi
done
run_selected 0 --jobs 2 --list --filter batch batch
cp out names
(( $(wc -l < names) == 3 )) || exit 1
for mode in --find-library --as-module; do
  run_selected 0 --workspace . "$mode" --affected batch/value.dx --list batch/*.test.dx
  cmp names out
done
if [[ -d $DX_CACHE_DIR/dx-tests-v4 ]]; then
  i=0
  for record in "$DX_CACHE_DIR"/dx-tests-v4/*.bin; do
    [[ -f $record ]] || continue
    if (( i % 2 == 0 )); then printf 'damaged\n' >| "$record"; fi
    i=$((i + 1))
  done
  (( i >= 35 )) || false
fi
printf '%s\n' 'batch/00.test.dx: input batch/value.dx' 'batch/17.test.dx: input batch/value.dx' \
  'batch/34.test.dx: input batch/value.dx' > parallel
run_selected 0 --explain --jobs 2 --list --stdin-import batch/value.dx batch <proposal
cmp names out
cmp parallel err
run_selected 0 --explain --jobs 2 --stdin-import batch/value.dx batch <proposal
grep -Fxq '3 passed, 0 failed, 0 file errors' out
cmp parallel err
printf '%s\0' batch/value.dx > batch-inputs
for opt in --list --explain; do
  printf '\377' | run_selected 1 --jobs 2 "$opt" --stdin-import batch/value.dx batch
  [[ ! -s out ]] || false
  printf '%s\n' '<stdin>: invalid UTF-8' | cmp - err
done
for pass in mixed warm; do
  run_selected 0 --explain --jobs 2 --list --affected0-from batch-inputs batch
  cmp names out
  cmp parallel err
  # Recheck the middle suite between two hits without moving the name.
  if [[ $pass == mixed ]]; then printf '\n' >> batch/17.test.dx; fi
  run_selected 0 --explain --jobs 2 --affected batch/value.dx batch
  grep -Fxq '3 passed, 0 failed, 0 file errors' out
  cmp parallel err
done

# A test name can contain the plan delimiter and the caller's path can contain a line break.
odd=$'two\nlines.test.dx'
printf '%s\n' '(test "a\u0000b" true)' > "$odd"
for pass in cold warm; do
  printf '%s\0' "$odd" >| odd-inputs
  run_selected 0 --explain --list --affected0-from - "$odd" <odd-inputs
  printf '%s:1:18 a\0b\n' "$odd" | cmp - out
  printf '%s\n' '"two\nlines.test.dx": input "two\nlines.test.dx"' | cmp - err
done

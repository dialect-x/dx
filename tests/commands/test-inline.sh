#!/usr/bin/env bash
# Compares inline discovery with explicit suites under the same grant.
set -euCo pipefail
source "$(dirname -- "$0")/test-fixture.sh" "$@"
work=$(scratch_directory test-inline)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
mkdir "$work/project"
cd "$work/project"
fixture_git init -q
mkdir 'app λ' provider
printf '%s\n' '(library "provider" (expose value))' > provider/lib.dx
printf '%s\n' '(export/fn n [] i32/T 5)' > provider/value.dx
cd 'app λ'
printf '%s\n' '(library "app" (depend p (path "../provider")))' > lib.dx
printf '%s\n' '(import p/value)' '(test "embedded" (= (value/n) 5))' > a.dx
printf '%s\n' '(test "separate" true)' > b.test.dx
cat > c.dx <<'DX'
; @module
; @example
; ```dx
; (test "example" (= (answer) 7))
; ```

(fn answer [] i32/T 7)
DX
# Ordinary code without tests must not be compiled as a suite.
printf '%s\n' '; (test "comment" false)' '(fn unused [] text/T (missing "(test"))' > d.dx
ln -s a.dx skip.dx
mkdir _build .hidden node_modules
for dir in _build .hidden node_modules; do printf '%s\n' '(test "excluded" false)' > "$dir/skip.dx"; done
cd ..
fixture_git add .
fixture_git commit -qm first
"$dx" test --workspace . --list 'app λ/'{a.dx,b.test.dx,c.dx} > "$work/names"
[[ $(wc -l < "$work/names") -eq 3 ]] || false
run_test 0 --workspace . --list 'app λ'
grep ' separate$' "$work/names" | cmp - "$work/out"
run_test 0 --workspace . --list --inline 'app λ'
cmp "$work/names" "$work/out"
printf '%s\0' 'app λ' 'app λ/a.dx' 'app λ' | run_test 0 --workspace . --inline --list --files0-from -
cmp "$work/names" "$work/out"
run_test 0 --workspace . --inline 'app λ'
grep -Fxq '3 passed, 0 failed, 0 file errors' "$work/out"
run_test 1 --inline 'app λ'
grep -Fq 'outside the granted directory' "$work/err"
run_test 2 --inline --markdown
run_test 2 --markdown --inline
run_test 2 --inline --stdin-file 'app λ/a.dx' </dev/null
run_test 0 --workspace . --inline --filter example --list 'app λ'
grep ' example$' "$work/names" | cmp - "$work/out"

# A revised sibling input selects only the ordinary source containing its caller.
printf '%s\n' '(export/fn n [] i32/T 6)' > "$work/draft"
run_test 1 --workspace . --inline --stdin-import provider/value.dx 'app λ' < "$work/draft"
grep -Fq 'FAIL embedded' "$work/err"
grep -Fxq '0 passed, 1 failed, 0 file errors' "$work/out"
cp "$work/draft" provider/value.dx
run_test 0 --workspace . --inline --changed --list --explain 'app λ'
grep ' embedded$' "$work/names" | cmp - "$work/out"
printf 'app λ/a.dx: input provider/value.dx\n' | cmp - "$work/err"
run_test 1 --workspace . --inline --affected provider/value.dx 'app λ'
grep -Fq 'FAIL embedded' "$work/err"
printf '%s\n' '(test "unfinished"' > 'app λ/broken.dx'
run_test 1 --workspace . --inline --list 'app λ'
grep -Fq 'broken.dx' "$work/err"
printf '\377\n' >| 'app λ/broken.dx'
run_test 1 --workspace . --inline --list 'app λ'
grep -Fq 'broken.dx: invalid UTF-8' "$work/err"
echo 'Inline discovery matched explicit tests, examples and affected callers'

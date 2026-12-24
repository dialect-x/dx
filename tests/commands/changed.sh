#!/usr/bin/env bash
# Checks suite selection against real listing records in a disposable checkout.
set -euCo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
mkdir -p "$work/sample suite"/{tests,tools,example}
cd "$work/sample suite"
git init -q
cp "$repo/dx" .
cp "$repo/tests/changed.sh" tests/
cp "$repo/tools/"{test-command,command-help}.sh tools/
cp -R "$repo/std" .
ln -s "${1:-$repo}/lib" lib
echo '(fn value [] i32/T 42)' >example/leaf.dx
printf '%s\n' '(import leaf)' '(fn answer [] i32/T (leaf/value))' >example/middle.dx
printf '%s\n' '(import middle)' '(test "dependent" (= (middle/answer) 42))' >example/first.test.dx
echo '(test "unrelated" true)' >example/second.test.dx
git add -f .
git -c user.name=Fixture -c user.email=test@example.invalid -c commit.gpgSign=false commit -qm base
changed=(bash tests/changed.sh --compiler "${DX_COMPILER:-$PWD/lib/dx.wasm}")
"${changed[@]}" >"$work/cold"
grep -qx '2 passed, 0 failed, 0 file errors' "$work/cold"
"${changed[@]}" --list >"$work/clean"
[[ ! -s $work/clean ]]
printf '\n' >>example/leaf.dx
"${changed[@]}" >"$work/edit"
grep -qx '1 passed, 0 failed, 0 file errors' "$work/edit"
"${changed[@]}" --list >"$work/warm"
echo example/first.test.dx | cmp - "$work/warm"
# A compiler edit selects everything even without a buildable compiler.
mkdir compiler
echo '(' >compiler/lookup.dx
bash tests/changed.sh --list >"$work/broad"
printf '%s\n' example/{first,second}.test.dx | cmp - "$work/broad"
rm compiler/lookup.dx
# The parallel listing must be available immediately after accepting the edit.
git add example/leaf.dx
git -c user.name=Fixture -c user.email=test@example.invalid -c commit.gpgSign=false commit -qm edit
"${changed[@]}" --list >"$work/accepted"
[[ ! -s $work/accepted ]]
echo '(fn value [] i32/T false)' >|example/leaf.dx
if "${changed[@]}" >"$work/type" 2>&1; then exit 1; fi
[[ $(grep -c 'function result expects i32/T, got bool/T' "$work/type") == 1 ]]
echo '(fn value [] i32/T 1)' >|example/leaf.dx
if "${changed[@]}" >"$work/failing" 2>&1; then exit 1; fi
grep -qx '0 passed, 1 failed, 0 file errors' "$work/failing"
echo '(test "new suite" true)' >example/third.test.dx
"${changed[@]}" --list >"$work/new"
printf '%s\n' example/{first,third}.test.dx | cmp - "$work/new"
echo '(fn value [] i32/T 0)' >|example/leaf.dx
touch -t 200001010000 example/leaf.dx
if "${changed[@]}" >"$work/bad" 2>&1; then exit 1; fi
grep -q 'dependent' "$work/bad"

#!/usr/bin/env bash
# Checks suite selection against real listing records in a disposable checkout.
set -euCo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
portable=no
if [[ ${1-} == --compiler ]]; then
  [[ $(uname -sm) == 'Linux x86_64' && $BASH_VERSINFO -ge 5 ]] || exit 0
  portable=yes
  compiler=$2
  if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-changed.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
mkdir -p "$work/sample suite"/{tests,tools,example}
cd "$work/sample suite"
while IFS= read -r name; do unset "$name"; done < <(git rev-parse --local-env-vars)
git init -q
cp "$repo/dx" .
cp "$repo/tests/changed.sh" tests/
cp "$repo/tools/"{test-command.sh,command-help.sh,scalar-options.txt} tools/
cp -R "$repo/std" .
if [[ $portable == yes ]]; then
  mkdir compiler lib blocked
  cp "$compiler" lib/dx.wasm
  cp "$repo"/compiler/*.dx compiler/
  cp "$repo"/tools/*.{dx,sh,wat} tools/
  rm -- compiler/*.test.dx tools/*.test.dx
  printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/node-called"' 'exit 91' >blocked/node
  chmod +x blocked/node
  export PATH="$PWD/blocked:$PATH"
else
  ln -s "${1:-$repo}/lib" lib
fi
echo '(export/fn value [] i32/T 42)' >example/leaf.dx
printf '%s\n' '(import leaf)' '(export/fn answer [] i32/T (leaf/value))' >example/middle.dx
printf '%s\n' '(import middle)' '(test "dependent" (= (middle/answer) 42))' >example/first.test.dx
# Only the documentation example imports this branch.
echo '(export/fn ready [] bool/T true)' >example/flag.dx
printf '%s\n' '(import flag)' '(export/fn ready [] bool/T (flag/ready))' >example/other.dx
cat >example/second.test.dx <<'DX'
; Checks a value obtained through an example.
; @example
; ~~~dx
; (import other)
; (test "unrelated" (check (other/ready)))
; ~~~
(fn check [(value bool/T)] bool/T value)
DX
git add -f .
git -c user.name=Fixture -c user.email=test@example.invalid -c commit.gpgSign=false commit -qm base
changed=(bash tests/changed.sh --compiler "${DX_COMPILER:-$PWD/lib/dx.wasm}")
"${changed[@]}" --explain >"$work/cold" 2>"$work/cold-reason"
grep -Fxq 'All suites: no usable listing cache' "$work/cold-reason"
grep -qx '2 passed, 0 failed, 0 file errors' "$work/cold"
"${changed[@]}" --list >"$work/clean"
[[ ! -s $work/clean ]] || false
cp example/flag.dx "$work/original"
printf '\n' >>example/flag.dx
"${changed[@]}" --explain --list >"$work/marked" 2>"$work/marked-reason"
echo example/second.test.dx | cmp - "$work/marked"
grep -Fxq 'example/second.test.dx: changed input example/flag.dx' "$work/marked-reason"
cp "$work/original" example/flag.dx
printf '\n' >>example/leaf.dx
"${changed[@]}" --explain >"$work/edit" 2>"$work/edit-reason"
grep -Fxq 'example/first.test.dx: changed input example/leaf.dx' "$work/edit-reason"
grep -qx '1 passed, 0 failed, 0 file errors' "$work/edit"
"${changed[@]}" --list >"$work/warm"
echo example/first.test.dx | cmp - "$work/warm"
# A compiler edit selects everything even without a buildable compiler.
if [[ $portable == yes ]]; then mv compiler/lookup.dx "$work/lookup.dx"; else mkdir compiler; fi
echo '(' >compiler/lookup.dx
bash tests/changed.sh --explain --list >"$work/broad" 2>"$work/broad-reason"
grep -Fxq 'All suites: shared input compiler/lookup.dx' "$work/broad-reason"
printf '%s\n' example/{first,second}.test.dx | cmp - "$work/broad"
rm compiler/lookup.dx
if [[ $portable == yes ]]; then mv "$work/lookup.dx" compiler/lookup.dx; fi
# The parallel listing must be available immediately after accepting the edit.
git add example/leaf.dx
git -c user.name=Fixture -c user.email=test@example.invalid -c commit.gpgSign=false commit -qm edit
"${changed[@]}" --list >"$work/accepted"
[[ ! -s $work/accepted ]] || false
if [[ $portable == yes ]]; then
  export DX_CACHE_DIR=$work/default-cache
  bash tests/changed.sh >"$work/default"
  grep -qx '2 passed, 0 failed, 0 file errors' "$work/default"
  bash tests/changed.sh --list >"$work/default-clean"
  [[ ! -s $work/default-clean ]] || false
  echo >>example/leaf.dx
  bash tests/changed.sh --list >"$work/default-edit"
  echo example/first.test.dx | cmp - "$work/default-edit"
  export DX_CACHE_DIR=$work/cache
fi
echo '(export/fn value [] i32/T false)' >|example/leaf.dx
if "${changed[@]}" >"$work/type" 2>&1; then exit 1; fi
[[ $(grep -c 'function result expects i32/T, got bool/T' "$work/type") == 1 ]] || false
echo '(export/fn value [] i32/T 1)' >|example/leaf.dx
if "${changed[@]}" >"$work/failing" 2>&1; then exit 1; fi
grep -qx '0 passed, 1 failed, 0 file errors' "$work/failing"
echo '(test "new suite" true)' >example/third.test.dx
"${changed[@]}" --explain --list >"$work/new" 2>"$work/new-reasons"
grep -Fxq 'example/third.test.dx: missing or stale listing' "$work/new-reasons"
printf '%s\n' example/{first,third}.test.dx | cmp - "$work/new"
echo '(export/fn value [] i32/T 0)' >|example/leaf.dx
touch -t 200001010000 example/leaf.dx
if "${changed[@]}" >"$work/bad" 2>&1; then exit 1; fi
grep -q 'dependent' "$work/bad"

# The first and third suites share a worker, so concatenating output would reorder them.
printf '\n' >>example/second.test.dx
"${changed[@]}" --jobs 1 --list >"$work/serial"
"${changed[@]}" --jobs 2 --list >"$work/parallel"
printf '%s\n' example/{first,second,third}.test.dx | cmp - "$work/parallel"
cmp "$work/serial" "$work/parallel"
"${changed[@]}" --jobs 2 --explain --list >"$work/explained" 2>"$work/why"
cmp "$work/serial" "$work/explained"
printf '%s\n' 'example/first.test.dx: changed input example/leaf.dx' \
  'example/second.test.dx: changed input example/second.test.dx' \
  'example/third.test.dx: changed input example/third.test.dx' 'Selected 3 of 3 suites' | cmp - "$work/why"
if "${changed[@]}" --jobs 0 --list >"$work/invalid" 2>&1; then exit 1
else [[ $? == 2 ]]; fi
# A worker error must fail selection before any partial list reaches the caller.
mkdir "$work/bin"
ENGINE=$(type -P wasmtime)
export ENGINE
cat >"$work/bin/wasmtime" <<'SH'
#!/usr/bin/env bash
if [[ " $* " == *" --affected "* ]]; then
  while IFS= read -r -d '' field; do
    if [[ $field == example/second.test.dx ]]; then exit 17; fi
  done
  printf 'example/first.test.dx\0'
  exit 0
fi
exec "$ENGINE" "$@"
SH
chmod +x "$work/bin/wasmtime"
if PATH="$work/bin:$PATH" "${changed[@]}" --jobs 2 --list >"$work/partial"; then exit 1
else [[ $? == 17 && ! -s $work/partial ]]; fi
if [[ $portable == yes ]]; then
  [[ ! -e blocked/node-called && ! -e lib/test-files.wasm && ! -e lib/test-record.wasm ]] || false
fi

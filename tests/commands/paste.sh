#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-paste.XXXXXXXX")
source "$repo/tests/stdio-session.sh"
cd "$work"
printf 'A\r\n\nC' > left
printf 'first\nsecond\n' > right
: > empty
{ printf 'a%.0s' {1..4095}; printf '🙂\r\nend\n'; } > wide
{ printf 'a%.0s' {1..4095}; printf '🙂|first\nend|second\n'; } > expected
printf 'ok\nx\377' > invalid

check_paste() {
  local status=0
  "$@" left right > out
  printf 'A\tfirst\n\tsecond\nC\t\n' | cmp - out
  "$@" --separator ' → ' right left > out
  printf 'first → A\nsecond → \n → C\n' | cmp - out
  "$@" empty empty > out
  [[ ! -s out ]] || exit 1
  "$@" -s '|' wide right > out
  cmp expected out
  printf 'a\nb' | "$@" - right -s '' > out
  printf 'afirst\nbsecond\n' | cmp - out
  printf 'a\n' | "$@" right - > out
  printf 'first\ta\nsecond\t\n' | cmp - out

  "$@" right invalid > out 2> err || status=$?
  [[ $status == 1 ]] || exit 1
  printf 'first\tok\n' | cmp - out
  grep -Fxq 'paste: invalid: invalid UTF-8 at byte 4' err
  status=0
  "$@" - - </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]] || exit 1
  grep -Fq 'only one input can be stdin' err
  status=0
  "$@" left missing > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]] || exit 1
  grep -Eq '^paste: missing: file error [0-9]+$' err
}

script="$repo/tests/fixtures/cli/paste.dx"
"$repo/dx" build "$script" -o paste.wasm
check_paste wasmtime run --dir . paste.wasm
"$repo/dx" build "$repo/tests/fixtures/file-lines.dx" -o file-lines.wasm
wasmtime run --dir . file-lines.wasm
# Verify that a complete row is available while the input pipe is still open.
start_session wasmtime run --dir . paste.wasm - right
printf 'early\n' >&3
expect_line $'early\tfirst'
printf 'late\n' >&3
expect_line $'late\tsecond'
stop_session

# A bad left input must fail even if the right pipe has supplied no bytes.
printf '\377' > bad-first
bad_first() { exec wasmtime run --dir . paste.wasm bad-first - 2>&1; }
start_session bad_first
expect_line 'paste: bad-first: invalid UTF-8 at byte 0'
status=0
wait "$pid" || status=$?
pid=
exec 3>&- 4<&-
[[ $status == 1 ]] || exit 1
if [[ ${1-} == --native ]]; then
  check_paste "$repo/dx" run --read-dir . "$script"
  "$repo/dx" build --read-dir . "$script" --format native -o paste
  check_paste env -i PATH=/nonexistent ./paste
fi

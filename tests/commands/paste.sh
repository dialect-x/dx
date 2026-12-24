#!/usr/bin/env bash
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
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
  [[ ! -s out ]]
  "$@" -s '|' wide right > out
  cmp expected out
  printf 'a\nb' | "$@" - right -s '' > out
  printf 'afirst\nbsecond\n' | cmp - out
  printf 'a\n' | "$@" right - > out
  printf 'first\ta\nsecond\t\n' | cmp - out

  "$@" right invalid > out 2> err || status=$?
  [[ $status == 1 ]]
  printf 'first\tok\n' | cmp - out
  grep -Fxq 'paste: invalid: invalid UTF-8 at byte 4' err
  status=0
  "$@" - - </dev/null > out 2> err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -Fq 'only one input can be stdin' err
  status=0
  "$@" left missing > out 2> err || status=$?
  [[ $status == 1 && ! -s out ]]
  grep -Eq '^paste: missing: file error [0-9]+$' err
}

script="$repo/app/paste.dx"
"$repo/dx" build "$script" -o paste.wasm
check_paste wasmtime run --dir . paste.wasm
"$repo/dx" build "$repo/tests/fixtures/file-lines.dx" -o file-lines.wasm
wasmtime run --dir . file-lines.wasm
# Verify that a complete row is available while the input pipe is still open.
(
  coproc FILTER { exec wasmtime run --dir . paste.wasm - right; }
  pid=$FILTER_PID
  trap 'kill "$pid" 2>/dev/null || true' EXIT
  printf 'early\n' >&"${FILTER[1]}"
  read -r -t 10 row <&"${FILTER[0]}"
  [[ $row == $'early\tfirst' ]]
  input=${FILTER[1]}
  exec {input}>&-
  wait "$pid"
  trap - EXIT
)
# A bad left input must fail even if the right pipe has supplied no bytes.
(
  printf '\377' > bad-first
  coproc FILTER { exec wasmtime run --dir . paste.wasm bad-first - 2>&1; }
  pid=$FILTER_PID
  trap 'kill "$pid" 2>/dev/null || true' EXIT
  read -r -t 10 row <&"${FILTER[0]}"
  [[ $row == "paste: bad-first: invalid UTF-8 at byte 0" ]]
  status=0
  wait "$pid" || status=$?
  [[ $status == 1 ]]
  trap - EXIT
)
if [[ ${1-} == --native ]]; then
  check_paste "$repo/dx" run --read-dir . "$script"
  "$repo/dx" build --read-dir . "$script" --format native -o paste
  check_paste env -i PATH=/nonexistent ./paste
fi

#!/usr/bin/env bash
# Exercises file and pipe formatting through the launcher with Node blocked.
set -euCo pipefail
unset CDPATH
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
fmt=("$root/dx" fmt)
if [[ -n ${DX_COMPILER-} ]]; then fmt+=(--compiler "$DX_COMPILER"); fi
work=$(mktemp -d)
work=$(cd "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin
printf '%s\n' '#!/bin/sh' 'echo node >> calls' 'exit 45' > bin/node
chmod +x bin/node
export PATH="$work/bin:$PATH" DX_CACHE_DIR="$work/cache"

run() {
  local expected=$1 status=0
  shift
  "${fmt[@]}" "$@" >| out 2>| err || status=$?
  if [[ $status != "$expected" || -e calls ]]; then
    echo "dx fmt $* returned $status, expected $expected with Node blocked" >&2
    cat err >&2
    exit 1
  fi
  [[ ! -s out || ${1-} == - ]]
}

bad='bad input.dx'
invalid() {
  printf %s "$1" >| "$bad"
  run 1 "$bad"
  printf '%s:%s\n' "$bad" "$2" | cmp - err
  printf %s "$1" | cmp - "$bad"
  run 1 --check "$bad"
  printf '%s:%s\n' "$bad" "$2" | cmp - err
  printf %s "$1" | cmp - "$bad"
}
invalid $'  (fn f [] i32/T 1\n(fn g [] i32/T 2)' "1:3: unclosed '('"
invalid $'; comment )\r\n\r\n  ("🙂" [x})' "3:10: expected ']', found '}'"
invalid '  ]' "1:3: unexpected ']'"
invalid '(()))' "1:5: unexpected ')'"
invalid $'  (fn f [] text/T\r  "oops)' '2:3: unterminated string'
invalid '🙂]' "1:2: unexpected ']'"
invalid ']' "1:1: unexpected ']'"
error="$bad:1:1: unexpected ']'"

before=$'(f\nx)'
after=$'(f\n  x)'
for input in "$before" "$after" ''; do
  printf %s "$input" | run 0 -
  [[ ! -s err ]]
  if [[ $input == "$before" ]]; then
    printf %s "$after" | cmp - out
    printf %s "$input" | run 1 --check -
    printf '<stdin>\n' | cmp - err
  else
    printf %s "$input" | cmp - out
    printf %s "$input" | run 0 --check -
    [[ ! -s err ]]
  fi
done
printf ']' | run 1 -
[[ ! -s out ]]
printf "%s\n" "<stdin>:1:1: unexpected ']'" | cmp - err

markdown=$'📄\r\n~~~lisp\r\n(f\r\nx)\r\n~~~\n~~~dx\n(g\nx)\n~~~\n~~~js\n(h\nx)\n~~~'
printf %s "$markdown" > guide.MD
run 1 --check guide.MD "$bad"
printf '%s\n' guide.MD "$error" | cmp - err
run 1 --check "$bad" guide.MD
printf '%s\n' "$error" guide.MD | cmp - err
run 1 guide.MD "$bad"
printf %s "$markdown" | cmp - guide.MD
run 0 guide.MD
printf '📄\r\n~~~lisp\r\n(f\r\n  x)\r\n~~~\n~~~dx\n(g\n  x)\n~~~\n~~~js\n(h\nx)\n~~~' | cmp - guide.MD

# Split a surrogate pair across the first 32768 UTF-16 units.
printf -v padded '%32767s' ''
padded=${padded// /x}🙂
printf '%s\r\n~~~dx\r\n(test "%s"\r\ntrue)\r\n~~~\r\n' "$padded" "$padded" > notes.MD
printf '(a)' > clean.dx
printf ' \t' > blank.dx
run 0 clean.dx blank.dx notes.MD
printf '(a)' | cmp - clean.dx
[[ ! -s blank.dx ]]
printf '%s\r\n~~~dx\r\n(test "%s"\r\n  true)\r\n~~~\r\n' "$padded" "$padded" | cmp - notes.MD
run 0 --check clean.dx blank.dx notes.MD

printf %s "$before" > valid.dx
usage() {
  run 2 "$@"
  grep -Eq 'dx fmt .*FILE\.\.\.' err
  printf %s "$before" | cmp - valid.dx
}
usage
usage --check
usage valid.dx --check
usage valid.dx --unknown
usage - valid.dx
usage valid.dx -
usage --check valid.dx "$bad" --unknown
usage --check valid.dx "$bad" -

for mode in write check; do
  if [[ $mode == check ]]; then
    run 1 --check missing.dx "$bad" valid.dx
    printf '%s\n' "$error" valid.dx >| expected
  else
    run 1 missing.dx "$bad" valid.dx
    printf '%s\n' "$error" >| expected
  fi
  head -1 err | grep -Eq '^missing\.dx: .*ENOENT'
  tail -n +2 err | cmp - expected
  printf %s "$before" | cmp - valid.dx
done

#!/usr/bin/env bash
# Checks that two launchers sharing an entry and cache resolve their own standard libraries.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx standard roots.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$PWD/cache"
entry=$PWD/shared.test.dx
printf '%s' '(import std/sample) (test "standard root" (sample/ok))' >"$entry"
for root in one two; do
  mkdir -p "$root/lib"
  cp -R "$repo"/{dx,compiler,tools,std} "$root/"
  cp "$compiler" "$root/lib/dx.wasm"
  value='true '
  if [[ $root == two ]]; then value=false; fi
  printf '(export/fn ok [] bool/T %s)' "$value" >"$root/std/sample.dx"
  touch -t 200001010000 "$root/std/sample.dx"
done
if [[ $(uname -sm) == 'Linux x86_64' && $BASH_VERSINFO -ge 5 ]]; then
  mkdir blocked
  printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/node-called"' 'exit 91' >blocked/node
  chmod +x blocked/node
  export PATH="$PWD/blocked:$PATH"
fi
run() {
  local status=0
  "$PWD/$1/dx" test "$entry" >|out 2>|err || status=$?
  if [[ $status != "$2" || -e blocked/node-called ]]; then cat out err >&2; exit 1; fi
  if (( status )); then
    printf '0 passed, 1 failed, 0 file errors\n' | cmp - out
    printf '%s:1:43: FAIL standard root (returned false)\n  (sample/ok)\n' "$entry" | cmp - err
  else
    [[ ! -s err ]] || false
    printf 'ok %s · standard root\n1 passed, 0 failed, 0 file errors\n' "$entry" | cmp - out
  fi
}
run one 0
run two 1
run one 0
# Invalidate one dependency while keeping the byte count and modification time.
cp -p two/std/sample.dx one/std/sample.dx
run one 1
printf '(export/fn ok [] bool/T true )' >|one/std/sample.dx
touch -t 200001010000 one/std/sample.dx
run one 0
unset DX_COMPILER
run two 1
run one 0

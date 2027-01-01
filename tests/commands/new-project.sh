#!/usr/bin/env bash
# Exercises both starter projects from outside the installation with Node blocked.
set -euCo pipefail
unset CDPATH DX_COMPILER
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
source "$repo/tools/scratch.sh"
work=$(scratch_directory new-project)
trap 'rm -rf -- "$work"' EXIT
[[ $# == 2 ]] || exit 2
case $1 in
  --compiler)
    dx=$repo/dx
    export DX_COMPILER=$2
    if [[ $DX_COMPILER != /* ]]; then DX_COMPILER=$PWD/$DX_COMPILER; fi ;;
  --package) dx=$(cd -P -- "$2" && pwd)/dx ;;
  *) exit 2 ;;
esac
mkdir "$work/bin" "$work/home"
export HOME=$work/home DX_CACHE_DIR=$work/cache PATH=$work/bin:$PATH
printf '%s\n' '#!/bin/sh' 'echo node >> "$HOME/calls"' 'exit 99' > "$work/bin/node"
chmod +x "$work/bin/node"
cd -P -- "$work"

reject() {
  local status=0 expected=$1
  shift
  "$dx" new "$@" >| out 2>| err || status=$?
  if [[ $status != "$expected" || -s out || ! -s err ]]; then
    cat out err >&2
    echo "Expected status $expected for dx new $*, got $status" >&2
    exit 1
  fi
}
reject 2
reject 2 --name
reject 2 --lib --lib repeated
reject 2 --unknown
reject 2 hello extra
reject 2 'my tool'
grep -Fq -- '--name' err
reject 2 --name 'true' reserved
reject 2 --name 'bad") (source "other' injected
[[ ! -e 'my tool' && ! -e reserved && ! -e injected && ! -e repeated ]]
# Run the guide as written, then exercise other names and an explicit target.
export PATH=${dx%/*}:$PATH
starter() {
  "$dx" run "$repo/tools/release-example.dx" sh "$1" 'Create a named project' < "$repo/docs/guide/cli.md" > "$2.sh"
  bash -eu "$2.sh" > "$2.out"
}
starter 1 command
grep -Fq 'ok greeting.test.dx · greet Ada' command.out
grep -Fxq 'Hello, Ada!' command.out
grep -Fxq 'Hello, world!' command.out
starter 2 library
grep -Fxq '(import labels/greeting)' library.out
grep -Fxq '"Hello, Ada!" : text/T' library.out
[[ ! -e 'shared labels/main.dx' ]]
"$dx" fmt --check hello 'shared labels'
mkdir 'work space'
"$dx" new 'work space/hello-2/'
(
  cd 'work space/hello-2'
  "$dx" check .
  "$dx" run . --help > help
  grep -Fq 'Usage: hello-2 ' help
  "$dx" build --target hello-2 -o hello.wasm
  wasmtime run hello.wasm | grep -Fx 'Hello, world!'
)
# A second invocation cannot replace an edited source or turn the library into a command.
printf '%s\n' '; local edit' >> 'shared labels/greeting.dx'
reject 1 --name tool 'shared labels'
[[ ! -e 'shared labels/main.dx' ]]
tail -n 1 'shared labels/greeting.dx' | grep -Fxq '; local edit'
ln -s absent linked
reject 1 linked
[[ -L linked && ! -e absent ]]
[[ -z $(find . -name '.dx-export-*' -print -quit) && ! -e $HOME/calls ]]

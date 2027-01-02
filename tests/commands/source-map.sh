#!/usr/bin/env bash
# Compares source positions with the instruction offsets of freshly built modules and commands.
set -euCo pipefail
tests=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
source "$tests/commands/binary.sh"
fixture=$tests/fixtures/source-map
repo=$(cd -P -- "${1:-$tests/..}" && pwd)
if [[ -n ${TMPDIR-} && $TMPDIR != /* ]]; then export TMPDIR=$PWD/$TMPDIR; fi
if [[ -n ${DX_COMPILER-} && $DX_COMPILER != /* ]]; then export DX_COMPILER=$PWD/$DX_COMPILER; fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-source-map-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P -- "$work"
export DX_CACHE_DIR=$PWD/cache
mkdir bin inputs
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 && -x $repo/lib/build-host ]]; then
  printf '%s\n' '#!/bin/sh' 'echo "Unexpected Node fallback" >&2' 'exit 97' >bin/node
  chmod +x bin/node
  export PATH=$PWD/bin:$PATH
fi
file="$PWD/src #.dx"
wasm="$PWD/bin/out #.wasm"
map=$wasm.map
run=(wasmtime run -W gc=y,function-references=y,tail-call=y)

fixed_heap() {
  local name=$1 size=$2
  "$repo/dx" build "$fixture/$name.dx" -o "$name.wasm"
  "${run[@]}" -C collector=null \
    -O "gc-heap-initial-size=$size,gc-heap-reservation=$size,gc-heap-may-move=n" "$name.wasm"
}

fixed_heap lookup 131072
fixed_heap decode 5242880
fixed_heap encode 5242880
"$repo/dx" build "$fixture/check.dx" -o check.wasm
"${run[@]}" --dir inputs::. check.wasm generate

check() {
  "${run[@]}" --dir . check.wasm "$@"
}

positions() {
  wasm-tools print --print-offsets "$wasm" -o listing.wat
  check "$1"
}

# Mapping must preserve every byte outside custom sections.
module() {
  cp "inputs/$1" "$file"
  "$repo/dx" build --module "$file" -o "$wasm.plain"
  "$repo/dx" build --module "$file" --source-map -o "$wasm"
  wasm-tools strip --all "$wasm.plain" -o plain.wasm
  wasm-tools strip --all "$wasm" | cmp plain.wasm -
  positions "$1"
  binary_module "${wasm%.wasm}" "$2" >>modules.binary
}

cp inputs/module-helper support.dx
module module '$example'
# Reuse the same paths and cache across command and module builds.
cp inputs/switch "$file"
# A command, a module and a cached command must keep each output's own permissions.
chmod 600 "$wasm"
chmod 640 "$map"
for kind in command exports command; do
  flags=()
  if [[ $kind == exports ]]; then flags=(--module); fi
  (umask 022; "$repo/dx" build ${flags[@]+"${flags[@]}"} --source-map "$file" -o "$wasm")
  [[ $(find "$wasm" -perm 600) == "$wasm" && $(find "$map" -perm 640) == "$map" ]] || false
  check "$kind"
done
module direct '$direct'
module indirect '$indirect'
sed '/^;; MODULES$/r modules.binary' "$fixture/invoke.wast" >invoke.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y invoke.wast

mapped() {
  "$repo/dx" build "$file" --source-map -o "$wasm"
  positions "$1"
}

bodies() {
  mapped "$1"
  "${run[@]}" "$wasm" | cmp greeting -
}

printf '🙂\n' >greeting
cp inputs/helper support.dx
cp inputs/body "$file"
bodies body
cp "$wasm" first.wasm
long=bin/🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂.bin
"$repo/dx" build --source-map "$file" -o "$PWD/$long"
check long "$long"
bodies body
cmp first.wasm "$wasm"
cp inputs/joined "$file"
bodies joined
cp inputs/shifted support.dx
bodies shifted
cp "$wasm" before.wasm
cp "$map" before.map

reject() {
  local wanted=$1 status=0
  shift
  "$repo/dx" build "$file" "$@" -o "$wasm" --source-map 2>|error || status=$?
  if [[ $status != "$wanted" ]]; then
    cat error >&2
    echo "Expected exit $wanted, got $status" >&2
    exit 1
  fi
  cmp before.wasm "$wasm"
  cmp before.map "$map"
}

reject 2 --format wat
reject 2 --format native
cp inputs/invalid "$file"
reject 1
cp inputs/plain "$file"
"$repo/dx" build "$file" -o "$wasm"
check plain

for kind in closure trap generic; do
  cp "inputs/$kind-helper" support.dx
  cp "inputs/$kind" "$file"
  mapped "$kind"
  case $kind in
    closure) "${run[@]}" "$wasm" | cmp - <(printf '22\nOK\n') ;;
    trap) "${run[@]}" "$wasm" | cmp - /dev/null ;;
  esac
done

# The source URL is relative to the physical output directory.
cp inputs/dash './-trap #.dx'
mkdir bin/sub
ln -s bin/sub linked
"$repo/dx" build --source-map './-trap #.dx' -o linked/test.wasm
check dash
if "$repo/dx" run --source-map './-trap #.dx' 2>trap.log; then exit 1; fi
printf 'dX source locations\n  0: -trap%%20%%23.dx:1:20\n' >locations
tail -n 2 trap.log | cmp locations -
echo 'Source maps match the emitted commands and modules'

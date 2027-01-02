#!/usr/bin/env bash
# Exercises single-entry changes through the first and second WASI directory descriptors.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-directory-entries.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
fixture=$repo/tests/fixtures/directory-entries.dx
"$repo/dx" build "$fixture" -o entries.wasm
mkdir -p tree/資料 tree/empty
printf 'héllo 🌱' >original
cp original tree/資料/λ
if [[ ${1-} == --native ]]; then
  "$repo/dx" run --read-dir tree "$fixture" read
  cmp original tree/資料/λ
  [[ -d tree/empty && ! -L tree/資料/alias ]] || false
  writer=("$repo/dx" run --write-dir tree "$fixture")
else
  writer=(wasmtime run --dir tree::. entries.wasm)
fi
"${writer[@]}" create
[[ $(readlink tree/資料/🌱) == ./λ && $(readlink tree/link) == absent ]] || false
[[ -d tree/empty && ! -L tree/資料/bad ]] || false
cmp original tree/資料/λ
"${writer[@]}" remove
[[ -d tree/empty && ! -e tree/資料 && ! -L tree/link ]] || false

mkdir -p other/empty
touch tree/file other/file
printf 'héllö' >tree/notes
wasmtime run --dir tree::. --dir other::other entries.wasm metadata
[[ tree/notes -ef other/λ && -L tree/second && ! -e tree/alias ]] || false
wasmtime run --dir tree::. --dir other::other entries.wasm second
[[ -f tree/file && -d tree/empty && ! -L tree/alias ]] || false
[[ ! -e other/file && ! -e other/empty && $(readlink other/alias) == λ ]] || false

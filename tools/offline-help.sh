#!/usr/bin/env bash
# Reproduces the checkout help commands with a compiler built from the pinned release.
set -euCo pipefail
unset CDPATH
if [[ $# != 2 || ( $1 != --check && $1 != --write ) ]]; then
  echo 'Usage: tools/offline-help.sh (--check | --write) PINNED.wasm' >&2
  exit 2
fi
seed=$2
[[ $seed == /* ]] || seed=$PWD/$seed
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cp -- "$seed" "$work/seed.wasm"
read -r version expected < tools/seed.txt
sum=$(sha256sum < "$work/seed.wasm")
if [[ ${sum%% *} != "$expected" ]]; then
  echo "Expected the pinned $version command from tools/seed.sh" >&2
  exit 2
fi
tools/bootstrap.sh --command "$work/compiler.wasm" "$work/seed.wasm"
build() {
  local root=$1 entry=$2
  shift 2
  wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
    --dir "$root::." --dir std::std "$work/compiler.wasm" --std-preopen --entry "$entry.dx" "$@" build \
    </dev/null > "$work/$entry.wasm"
}
build pkg help --library
build tools operation-example
if [[ $1 == --write ]]; then
  stage=$(mktemp -d tools/offline/.help-XXXXXXXX)
  trap 'rm -rf -- "$stage" "$work"' EXIT
  for file in help.wasm operation-example.wasm; do
    cp "$work/$file" "$stage/$file"
    mv -f -- "$stage/$file" "tools/offline/$file"
  done
else
  for file in help.wasm operation-example.wasm; do
    cmp "$work/$file" "tools/offline/$file"
  done
fi

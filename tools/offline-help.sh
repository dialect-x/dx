#!/usr/bin/env bash
# Reproduces the checkout help reader with a compiler built from the pinned release.
set -euCo pipefail
unset CDPATH
if [[ $# != 2 || ( $1 != --check && $1 != --write ) ]]; then
  echo 'Usage: tools/offline-help.sh (--check | --write) PINNED.wasm' >&2
  exit 2
fi
seed=$2
[[ $seed == /* ]] || seed=$PWD/$seed
source "$(dirname -- "$0")/scratch.sh"
cd -- "$(dirname -- "$0")/.."
work=$(scratch_directory help)
trap 'rm -rf -- "$work"' EXIT
cp -- "$seed" "$work/seed.wasm"
read -r version expected < tools/seed.txt
if type -P sha256sum >/dev/null; then sum=$(sha256sum < "$work/seed.wasm")
else sum=$(shasum -a 256 < "$work/seed.wasm")
fi
if [[ ${sum%% *} != "$expected" ]]; then
  echo "Expected the pinned $version command from tools/seed.sh" >&2
  exit 2
fi
tools/bootstrap.sh --command "$work/compiler.wasm" "$work/seed.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
  --dir support::. --dir std::std "$work/compiler.wasm" --std-preopen --entry checkout-help.dx --library build \
  </dev/null > "$work/help.wasm"
if [[ $1 == --write ]]; then
  stage=$(mktemp -d tools/offline/.help-XXXXXXXX)
  trap 'rm -rf -- "$stage" "$work"' EXIT
  cp "$work/help.wasm" "$stage/help.wasm"
  mv -f -- "$stage/help.wasm" tools/offline/help.wasm
else
  cmp "$work/help.wasm" tools/offline/help.wasm || {
    code=$?
    if [[ $code == 1 ]]; then
      printf 'Refresh the offline help reader with tools/offline-help.sh --write %q\n' "$seed" >&2
    fi
    exit "$code"
  }
fi

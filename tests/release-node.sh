#!/usr/bin/env bash
# Checks the Node bootstrap options and compares native builds with the JavaScript reference.
set -euCo pipefail
unset CDPATH
if [[ $# != 1 && ( $# != 2 || ${2-} != --native ) ]]; then
  echo 'Usage: tests/release-node.sh RELEASE_DIRECTORY [--native]' >&2
  exit 2
fi
tests=$(cd -- "$(dirname -- "$0")" && pwd)
release=$(cd -- "$1" && pwd)
bash "$tests/../tools/check-release.sh" --local "$release"
if [[ $OSTYPE == darwin* ]]; then
  bash "$tests/release-downloads.sh" "$release" --checkout
fi
# Exercise the bootstrap argument checks without granting a valid seed.
reject_output() {
  local expected=$1 message
  shift
  if message=$(node "$tests/bootstrap.mjs" missing.wasm "$@" 2>&1); then exit 1; fi
  [[ $message == *"$expected"* ]] || { echo "$message" >&2; exit 1; }
}
reject_output 'Output already exists' --save-command "$release/dx.wasm"
reject_output 'distinct command and adapter' --save-command "$release/dx.wasm" --keep-adapter "$release/./dx.wasm"
reject_output 'Usage:' --commands-only --save-command "$release/dx.wasm"
reject_output 'Usage:' --commands-only --native-wasm
reject_output 'Usage:' --native --native-wasm
reject_output 'Usage:' --mutate
reject_output 'Usage:' --native-wasm --mutate
reject_output 'Usage:' --native --shared-adapter "$release/dx.wasm"
reject_output 'Usage:' --commands-only --shared-adapter ''
bash "$tests/../tools/check-release.sh" --local "$release"
if [[ ${2-} == --native && $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  source "$tests/../tools/scratch.sh"
  work=$(scratch_directory release-node)
  trap 'rm -rf -- "$work"' EXIT
  mkdir "$work/installed tools" "$work/home"
  tar -xzf "$release/dx-tools.tar.gz" -C "$work/installed tools"
  bundle="$work/installed tools/dx-tools"
  export WASMTIME_C_API=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
  export HOME="$work/home" PATH="$bundle:$PATH"
  unset DX_COMPILER DX_CACHE_DIR
  cd "$work"
  bash "$bundle/tools/build-host.sh"
  bash "$bundle/tools/test-host.sh" --install
  node "$tests/build-session.mjs" --compiler "$bundle/lib/dx.wasm" --launcher "$bundle/dx"
fi

#!/usr/bin/env bash
# Restores the checkout reference implementations only in the launcher's private comparison tree.
set -euCo pipefail
unset CDPATH
[[ $# == 2 && -d $1 && ! -e $2 && ! -L $2 ]] || exit 2
repo=$(cd -P -- "${BASH_SOURCE[0]%/*}/.." && pwd)
cp -R -- "$1" "$2"
cp -- "$repo/tools/"{artifact,build-session,cache-dir,check-session,check-source,compile-evaluator,component,documentation,eval,eval-preview,eval-runtime,local-compiler,standalone-cache,standalone-session,standalone,test-compiler,test-discovery,test-runtime,test,transfer}.mjs "$2/tools/"
export DX_CACHE_DIR=${2%/*}/reference-cache
for entry in support/documentation-reader tools/test-discovery; do
  "$repo/dx" build --compiler "$1/lib/dx.wasm" --module "$repo/$entry.dx" -o "$2/lib/${entry#*/}.wasm"
done

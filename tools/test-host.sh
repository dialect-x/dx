#!/usr/bin/env bash
# Builds the native test engine and its dX reporter for the current installation.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The test host requires Linux amd64.' >&2; exit 2; }
tools=$(cd -- "$(dirname -- "$0")" && pwd)
lib=$tools/../lib
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
if [[ ! -f $sdk/lib/libwasmtime.a ]]; then
  echo 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' >&2
  exit 2
fi
work=$(mktemp -d "$lib/.dx-test-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir "$tools::." --dir "$tools/../std::std" \
  "$lib/dx.wasm" --std-preopen --entry test-output.dx build </dev/null >"$work/test-output.wasm"
"${CC:-cc}" -std=c11 -O2 -s -I"$sdk/include" "$tools/test-host.c" "$sdk/lib/libwasmtime.a" \
  -ldl -lm -lpthread -o "$work/test-host"
mv -T -- "$work/test-output.wasm" "$lib/test-output.wasm"
mv -T -- "$work/test-host" "$lib/test-host"

#!/usr/bin/env bash
# Builds the optional resident Wasm publisher next to the installed compiler.
set -euC
[[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]] || { echo 'The build host requires Linux amd64.' >&2; exit 2; }
tools=$(cd -- "$(dirname -- "$0")" && pwd)
lib=$tools/../lib
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
if [[ ! -f $sdk/lib/libwasmtime.a ]]; then
  echo 'Set WASMTIME_C_API to the unpacked Wasmtime v48.0.11 C API SDK.' >&2
  exit 2
fi
work=$(mktemp -d "$lib/.dx-host-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
# Both hosts give the isolated evaluator exactly the same engine options.
while read -r key value; do
  [[ $key =~ ^-[A-Z]$ && $value =~ ^[a-z0-9=,-]+$ ]] || exit 1
  printf '"%s", "%s",\n' "$key" "$value"
done < "$tools/scalar-options.txt" > "$work/scalar-options.h"
"${CC:-cc}" -I"$work" -std=c11 -O2 -s -I"$sdk/include" "$tools/build-host.c" "$sdk/lib/libwasmtime.a" \
  -ldl -lm -lpthread -o "$work/build-host"
mv -T -- "$work/build-host" "$lib/build-host"

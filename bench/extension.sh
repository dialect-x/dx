#!/usr/bin/env bash
# Builds the sample once and compares identical batches with fresh and resident hosts.
set -euCo pipefail
unset CDPATH
if (( $# > 1 )) || [[ ! ${1-6} =~ ^([1-9]|[1-9][0-9]|100)$ ]]; then
  echo 'Usage: bench/extension.sh [ROUNDS 1..100]' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
source tools/scratch.sh
work=$(scratch_directory extension-bench)
trap 'rm -rf -- "$work"' EXIT
sdk=${WASMTIME_C_API:-${XDG_DATA_HOME:-$HOME/.local/share}/dx/wasmtime-v48.0.11}
source bench/host.sh
"${CC:-cc}" -O2 -pthread -I"$sdk/include" support/app/extension-host.c "-L$sdk/lib" -lwasmtime \
  -Wl,-rpath,"$sdk/lib" -o "$work/host"
./dx build --module support/app/extension.dx -o "$work/edit.wasm"
# Compiling the driver on first launch can mask differences in child peaks on Linux.
driver=(./dx run --allow-run "$work/host" bench/extension.dx)
"${driver[@]}" --warm
"${driver[@]}" \
  "$work/host" "$work/edit.wasm" "${1-6}" "$os" "$arch" "$cpu"

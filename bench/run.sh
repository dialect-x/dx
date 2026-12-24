#!/usr/bin/env bash
# Pins the compiler and records the host used for the core workloads.
set -euCo pipefail
if (( $# )); then echo 'Usage: bench/run.sh' >&2; exit 2; fi
work=$(mktemp -d)
work=$(cd -- "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
if [[ -n ${DX_COMPILER-} ]]; then cp -- "$DX_COMPILER" "$work/compiler.wasm"; fi
cd -- "$(dirname -- "$0")/.."
if [[ ! -f $work/compiler.wasm ]]; then tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm; fi
export DX_COMPILER="$work/compiler.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
runtime=$(type -P wasmtime)
arch=$(uname -m)
if [[ $arch == x86_64 ]]; then arch=x64; fi
cpu=$(awk -F ': ' '/^model name/ {print $2; exit}' /proc/cpuinfo)
cp bench/map.dx "$work/map.dx"
cat bench/{run.sh,run.dx,map-call.dx,scalar-call.dx,sample.dx} >"$work/harness"
./dx build bench/scalar-call.dx -o "$work/scalar.wasm"
./dx build bench/map-call.dx -o "$work/call.wasm"
./dx run --allow-clock --allow-run "$runtime" --write-dir "$work" bench/run.dx \
  "$runtime" "$work" "$PWD/std" "$arch" "$(uname -n)" "$(uname -r)" "$cpu" "$("$runtime" --version)"

#!/usr/bin/env bash
# Keeps compiler snapshots and mapped build inputs together for the duration of the run.
set -euCo pipefail
if (( $# > 2 )) || [[ ! ${1-7} =~ ^[0-9]*[13579]$ ]]; then
  echo 'Usage: bench/call-positions.sh [ODD_SAMPLES [BASELINE.wasm]]' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-call-positions.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
compilers=()
if (( $# == 2 )); then
  cp -- "$2" "$work/0.wasm"
  compilers+=("$2")
fi
cd -- "$(dirname -- "$0")/.."
current="$work/${#compilers[@]}.wasm"
if [[ -n ${DX_COMPILER-} ]]; then
  cp -- "$DX_COMPILER" "$current"
  compilers+=("$DX_COMPILER")
else
  tools/bootstrap.sh --command "$current" lib/dx.wasm
  compilers+=("$PWD/compiler/lookup.dx")
fi
runtime=$(command -v wasmtime)
validator=$(command -v wasm-tools)
export DX_COMPILER="$current"
./dx build tools/mapped.dx -o "$work/mapped.wasm"
./dx run --allow-clock --allow-run "$runtime" --allow-run "$validator" --write-dir "$work" \
  bench/call-positions.dx "$runtime" "$validator" "$PWD" "$work" "${1-7}" "${compilers[@]}"

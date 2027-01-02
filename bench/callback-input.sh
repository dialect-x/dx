#!/usr/bin/env bash
# Runs the source-array adapter benchmark with independent diagnostic controls.
set -euCo pipefail
if (( $# > 3 )); then
  echo 'Usage: bench/callback-input.sh [SAMPLES [BASE.wasm|- [SHAPE]]]' >&2
  exit 2
fi
mode=single
base=${2-}
if [[ -n $base && $base != - ]]; then
  mode=paired
  [[ $base == /* ]] || base=$PWD/$base
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-callback-input.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
seed=${DX_COMPILER:-lib/dx.wasm}
tools/bootstrap.sh --module "$work/current.wasm" "$seed"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --dir bench::. --dir std::std \
  "$seed" --std-preopen --entry callback-input.dx build </dev/null > "$work/driver.wasm"
if [[ $mode == single ]]; then base=$work/current.wasm; fi
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  --preload "current=$work/current.wasm" --preload "control=$work/current.wasm" \
  --preload "base=$base" --preload "base-control=$base" \
  "$work/driver.wasm" "${1-15}" "$mode" "${3-}"

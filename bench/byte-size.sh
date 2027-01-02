#!/usr/bin/env bash
# Reports literal sizes only after Wasmtime verifies every measured command and module.
set -euCo pipefail
if (( $# )); then
  echo 'Usage: bench/byte-size.sh' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-byte-size.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
./dx build --module compiler/adapter.dx -o "$work/adapter.wasm"
./dx build bench/byte-size.dx -o "$work/driver.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
  --preload "current=$work/adapter.wasm" "$work/driver.wasm" > "$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"
sed -n 's/^;; size //p' "$work/check.wast"

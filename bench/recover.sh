#!/usr/bin/env bash
# Assembles the fixture before measuring repeated calls to the same Wasm reader.
set -euCo pipefail
if (( $# )); then
  echo 'Usage: bench/recover.sh' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-recover.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
./dx run bench/recovery-case.dx | wasm-tools parse - -o "$work/input.wasm"
./dx build --module tools/wasm-to-dx.dx -o "$work/reader.wasm"
./dx build bench/recover.dx -o "$work/driver.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  --preload "reader=$work/reader.wasm" "$work/driver.wasm" < "$work/input.wasm"

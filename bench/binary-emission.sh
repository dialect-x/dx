#!/usr/bin/env bash
# Validates one copy of each byte-identical sample before publishing the report.
set -euCo pipefail
if (( $# > 1 )) || [[ ! ${1-21} =~ ^[0-9]*[13579]$ ]]; then
  echo 'Usage: bench/binary-emission.sh [ODD_SAMPLES]' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-binary-emission.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/modules"
./dx build --module compiler/adapter.dx -o "$work/adapter.wasm"
./dx build bench/binary-emission.dx -o "$work/driver.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  --preload "current=$work/adapter.wasm" --dir "$work/modules::." "$work/driver.wasm" "${1-21}" > "$work/report"
for module in "$work"/modules/*.wasm; do
  wasm-tools validate "$module"
done
cat "$work/report"

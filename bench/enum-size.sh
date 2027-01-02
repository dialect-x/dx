#!/usr/bin/env bash
# Builds the full matrix once and measures validated commands without debug names.
set -euCo pipefail
if (( $# )); then
  echo 'Usage: bench/enum-size.sh' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-enum-size.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/raw" "$work/stripped"
./dx build --module compiler/adapter.dx -o "$work/adapter.wasm"
./dx build bench/enum-size.dx -o "$work/driver.wasm"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y --preload "current=$work/adapter.wasm")
files=(std/*.dx)
"${run[@]}" --dir "$work/raw::." --dir std::std "$work/driver.wasm" enum-size.dx "${files[@]#std/}"
for file in "$work"/raw/*.wasm; do
  output="$work/stripped/${file##*/}"
  wasm-tools strip -d '^name$' "$file" -o "$output"
  wasm-tools validate "$output"
done
"${run[@]}" --dir "$work/stripped::." "$work/driver.wasm"

#!/usr/bin/env bash
# Run the repository checker without requiring the native host SDK.
set -euC -o pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
"$repo/dx" build "$repo/pkg/check-docs.dx" -o "$work/check.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . "$work/check.wasm" "$@"

#!/usr/bin/env bash
# Pins one compiler for the driver and every subprocess it times.
set -euCo pipefail
if (( $# )); then
  echo 'Usage: bench/edit-command.sh' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-edit-command.XXXXXXXX")
work=$(cd -- "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
cd -- "$(dirname -- "$0")/.."
if [[ -n ${DX_COMPILER-} ]]; then
  cp -- "$DX_COMPILER" "$work/compiler.wasm"
else
  tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm
fi
export DX_COMPILER="$work/compiler.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
key=$(printf '%s' "$work/main.dx" | sha256sum)
remove=$(type -P rm)
./dx run --allow-clock --write-dir "$work" --allow-run "$PWD/dx" --allow-run "$remove" \
  --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
  bench/edit-command.dx "$PWD/dx" "$remove" "$work" "cache/dx-run-v1/${key%% *}"

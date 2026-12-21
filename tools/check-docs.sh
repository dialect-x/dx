#!/usr/bin/env bash
# Run the repository checker without requiring the native host SDK.
set -euC -o pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
module=check-docs
if [[ ${1-} == --links ]]; then
  module=check-links
  shift
elif [[ $# == 1 && $1 == --source ]]; then
  cd -- "$repo"
  module=check-source
  shift
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
build_checker() {
  "$repo/dx" build "$repo/pkg/$1.dx" -o "$work/check.wasm"
}
checker=(wasmtime run -W gc=y,function-references=y,tail-call=y --dir . "$work/check.wasm")
if [[ $module == check-source ]]; then
  # Keep the separate readers for a bundled catalog or a documentation compiler override.
  if [[ ! -e lib/catalog.wasm && -z ${DX_COMPILER-} ]] && build_checker check-source 2>/dev/null; then
    status=0
    "${checker[@]}" || status=$?
    [[ $status == 2 ]] || exit "$status"
  fi
  # Restore formatting diagnostics first on compiler failure or unreadable paths.
  node tools/indent-dx.mjs --check
  module=check-docs
fi
build_checker "$module"
"${checker[@]}" "$@"

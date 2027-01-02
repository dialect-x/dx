#!/usr/bin/env bash
# Run the repository checker without requiring the native host SDK.
set -euC -o pipefail
unset CDPATH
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
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-check-docs.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
build_checker() {
  "$repo/dx" build "$repo/support/$1.dx" -o "$work/check.wasm"
}
checker=(wasmtime run -W gc=y,function-references=y,tail-call=y --dir . "$work/check.wasm")
if [[ $module == check-source ]]; then
  if build_checker check-source 2>/dev/null; then
    status=0
    "${checker[@]}" || status=$?
    [[ $status == 2 ]] || exit "$status"
  fi
  # Use the seed formatter when the combined checker cannot build or finish its walk.
  ./dx fmt --check .
  module=check-docs
fi
build_checker "$module"
"${checker[@]}" "$@"

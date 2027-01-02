#!/usr/bin/env bash
# Runs the dX generator with a single UCD directory and publishes only complete output.
set -euC -o pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
write=0
if [[ ${1-} == --write ]]; then write=1; shift; fi
if (( $# > 1 )) || [[ $# == 1 && ( -z $1 || $1 == -* || $1 == *::* ) ]]; then
  echo 'Usage: tools/unicode.sh [--write] [UCD_DIRECTORY]' >&2
  exit 2
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/dx-unicode.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
"$repo/dx" build "$repo/tools/unicode.dx" -o "$work/unicode.wasm"
runner=(wasmtime run -W gc=y,function-references=y,tail-call=y)
if (( $# )); then
  directory=$1
else
  directory=$work
  "${runner[@]}" "$work/unicode.wasm" --sources > "$work/sources"
  while IFS= read -r url; do
    curl -qfsSL --max-filesize 4194304 "$url" > "$work/${url##*/}"
  done < "$work/sources"
fi

changed=()
for module in unicode character grapheme; do
  cat "$repo/std/$module.dx" > "$work/$module.original"
  "${runner[@]}" --dir "$directory::." "$work/unicode.wasm" "$module" < "$work/$module.original" > "$work/$module.dx"
  if ! cmp -s "$work/$module.original" "$work/$module.dx"; then changed+=("$module"); fi
done
if (( ${#changed[@]} == 0 )); then exit 0; fi
if (( !write )); then
  echo 'Regenerate with tools/unicode.sh --write' >&2
  exit 1
fi
stage=$(mktemp -d "$repo/std/.unicode.XXXXXXXX")
trap 'rm -rf -- "$work" "$stage"' EXIT
for module in "${changed[@]}"; do
  cat "$work/$module.dx" > "$stage/$module.dx"
  cmp "$work/$module.original" "$repo/std/$module.dx"
done
for module in "${changed[@]}"; do
  mv "$stage/$module.dx" "$repo/std/$module.dx"
done

#!/usr/bin/env bash
# Runs the dX generator with a single UCD directory and publishes only complete output.
set -euC -o pipefail
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
write=0
if [[ ${1-} == --write ]]; then write=1; shift; fi
if (( $# > 1 )) || [[ $# == 1 && ( -z $1 || $1 == -* || $1 == *::* ) ]]; then
  echo 'Usage: tools/unicode.sh [--write] [UCD_DIRECTORY]' >&2
  exit 2
fi

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
file=$repo/std/unicode.dx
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

cat "$file" > "$work/original"
"${runner[@]}" --dir "$directory::." "$work/unicode.wasm" < "$work/original" > "$work/generated"
if cmp -s "$work/original" "$work/generated"; then exit 0; fi
if (( !write )); then
  echo 'Regenerate with tools/unicode.sh --write' >&2
  exit 1
fi
stage=$(mktemp -d "$repo/std/.unicode.XXXXXXXX")
trap 'rm -rf -- "$work" "$stage"' EXIT
cat "$work/generated" > "$stage/unicode.dx"
cmp "$work/original" "$file"
mv "$stage/unicode.dx" "$file"

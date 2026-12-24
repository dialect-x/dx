#!/usr/bin/env bash
# Compares the pinned help snapshot with a fresh build on the same synthetic library.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
compiler=${DX_COMPILER:-$repo/lib/dx.wasm}
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
offline=$repo/tools/offline
mkdir "$work/std" "$work/operations"
"${engine[@]}" --dir "$repo/pkg::." --dir "$repo/std::std" "$compiler" \
  --std-preopen --entry help.dx --library build </dev/null > "$work/live.wasm"
"${engine[@]}" --dir "$work/operations" --dir "$repo/tools/builtin" "$offline/operation-example.wasm"
printf '%s\r\n' '; @module' '; 🙂 Index.' '' '; Keeps "x".' '; Uses ΟΣ.' '(fn get [] i32/T 1)' > "$work/source"

compare() {
  local expected=$1 reader status output="$work/live"
  shift
  for reader in "$work/live.wasm" "$offline/help.wasm"; do
    status=0
    "${engine[@]}" --dir "$work/std" --dir "$work/operations" "$reader" "$@" \
      < "$work/source" >| "$output" 2>| "$work/error" || status=$?
    if [[ $status != "$expected" ]]; then
      echo "$reader failed for $1 $2 $3 with status $status" >&2
      cat "$work/error" >&2
      exit 1
    fi
    if (( expected == 0 )); then
      [[ -s $output && ! -s $work/error ]]
    else
      [[ ! -s $output ]]
      printf 'No standard library documentation matches %s.\n' "$3" | cmp - "$work/error"
    fi
    output=$work/offline
  done
  cmp "$work/live" "$work/offline"
}

for format in plain sexp; do
  compare 0 "$format" file std/array ''
  if [[ $format == sexp ]]; then grep -Fq '(location 6 52 56)' "$work/offline"; fi
  for member in array/get text/format i32/less-equal-unsigned i64/greater-unsigned; do
    name=${member%/*}
    cp "$work/source" "$work/std/$name.dx"
    examples=()
    for file in "$work/operations/$name"-*.dx; do
      examples+=("$(cat "$file")")
    done
    compare 0 "$format" module "std/$name" '' "${examples[@]}"
    compare 0 "$format" module "std/$name" "${member#*/}" "${examples[@]}"
    if [[ $format == sexp ]]; then grep -Fq "(builtin ($member " "$work/offline"; fi
    compare 0 library "$format" "$member"
    if [[ $name == array ]]; then
      compare 0 library "$format" STD/array/G
      compare 0 library "$format" ος
      grep -Fq 'std/array/get' "$work/offline"
      compare 2 library "$format" οσ
      compare 2 library "$format" missing
    fi
    rm "$work/std/$name.dx"
  done
done

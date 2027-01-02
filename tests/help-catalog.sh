#!/usr/bin/env bash
# Compares the pinned snapshot with fresh checkout and installed readers on the same synthetic library.
set -euCo pipefail
unset CDPATH
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
compiler=${DX_COMPILER:-$repo/lib/dx.wasm}
source "$repo/tools/scratch.sh"
work=$(scratch_directory help-catalog)
trap 'rm -rf -- "$work"' EXIT
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y)
offline=$repo/tools/offline
mkdir "$work/std" "$work/operations"
for name in help checkout-help operation; do
  "${engine[@]}" --dir "$repo/support::." --dir "$repo/std::std" "$compiler" \
    --std-preopen --entry "$name.dx" --library build </dev/null > "$work/$name.wasm"
done
"${engine[@]}" --dir "$work/operations" --dir "$repo/tools/builtin" "$work/operation.wasm"
printf '%s\r\n' '; @module' '; 🙂 Index.' '' '; Keeps "x".' '; Uses ΟΣ.' '(export/fn get [] i32/T 1)' > "$work/source"

compare() {
  local expected=$1 reader status output
  local -a request
  shift
  for reader in "$work/help.wasm" "$work/checkout-help.wasm" "$offline/help.wasm"; do
    if [[ $reader == "$work/help.wasm" ]]; then
      request=(--dir "$work/std" --dir "$work/operations" "$reader" "$@")
      output=$work/installed
    else
      if [[ $1 == library ]]; then
        request=(--dir "$work/std" --dir "$repo/tools/builtin" "$reader" "$@")
      elif [[ $2 == module ]]; then
        request=(--dir "$repo/tools/builtin" "$reader" "${@:1:4}")
      else
        request=("$reader" "$@")
      fi
      output=$work/offline
    fi
    status=0
    "${engine[@]}" "${request[@]}" < "$work/source" >| "$output" 2>| "$work/error" || status=$?
    if [[ $status != "$expected" ]]; then
      echo "$reader failed for $1 $2 $3 with status $status" >&2
      cat "$work/error" >&2
      exit 1
    fi
    if (( expected == 0 )); then
      [[ -s $output && ! -s $work/error ]] || false
    else
      [[ ! -s $output ]] || false
      printf 'No standard library documentation matches %s.\n' "$3" | cmp - "$work/error"
    fi
    if [[ $output != "$work/installed" ]]; then cmp "$work/installed" "$output"; fi
  done
}

for format in plain sexp; do
  compare 0 "$format" file std/array ''
  if [[ $format == sexp ]]; then grep -Fq '(location 6 52 63)' "$work/offline"; fi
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

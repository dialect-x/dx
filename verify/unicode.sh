#!/usr/bin/env bash
# Checks pinned Unicode data, exhaustive scalar behavior, conformance vectors and tree shaking.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/unicode.sh [--compiler FILE.wasm] UCD_DIRECTORY' >&2
  exit 2
}
compiler=
if [[ ${1-} == --compiler && -f ${2-} ]]; then
  compiler=$2
  [[ $compiler == /* ]] || compiler=$PWD/$compiler
  shift 2
fi
[[ $# == 1 && -d $1 && $1 != -* ]] || usage
ucd=$(cd -- "$1" && pwd)
[[ $ucd != *::* ]] || usage
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-unicode.XXXXXXXX")
trap 'wait; rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
export DX_CACHE_DIR="$work/cache"
DX_COMPILER="$compiler" tools/unicode.sh "$ucd"
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
build() {
  "${run[@]}" --dir verify::. --dir std::std "$compiler" --std-preopen --entry "unicode-$1.dx" build > "$work/check-$1.wasm"
}
emit() {
  local entry=$1 output=$2
  shift 2
  "${run[@]}" --dir verify/unicode-probe::. --dir std::std "$compiler" --std-preopen \
    --entry "$entry.dx" emit "$@" > "$work/$output.wasm"
}
check() {
  local group=$1
  shift
  build "$group"
  "${run[@]}" --dir "$ucd::." "$@" "$work/check-$group.wasm" > "$work/$group.log"
}
properties() {
  emit property property is-letter is-digit is-whitespace is-scalar
  check character --preload "property=$work/property.wasm"
  emit base base value
  emit unused unused value
  emit property value value
  emit property basic is-scalar is-whitespace
  emit property digits is-digit
  emit property letters is-letter
  emit property both is-digit is-letter
}
sizes() {
  "${run[@]}" --dir "$work::." "$work/check-size.wasm" "$@"
}
jobs=()
properties &
jobs+=("$!")
build size
sizes exports > "$work/names"
names=()
while read -r name; do names+=("$name"); done < "$work/names"
emit conversion all "${names[@]}"
for group in case normalization vector; do
  check "$group" --preload "conversion=$work/all.wasm" &
  jobs+=("$!")
done
for start in 0 1 2 3; do
  (
    for ((i=start; i<${#names[@]}; i+=4)); do
      emit conversion "${names[i]}" "${names[i]}"
    done
  ) &
  jobs+=("$!")
done
for pid in "${jobs[@]}"; do wait "$pid"; done
sizes check
cat "$work"/{character,case,normalization,vector}.log

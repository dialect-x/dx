#!/usr/bin/env bash
# Checks scalar array links and casts across separately compiled modules.
set -euCo pipefail
unset CDPATH DX_COMPILER
compiler=
if [[ ${1-} == --compiler && -f ${2-} ]]; then
  compiler=$2
  [[ $compiler == /* ]] || compiler=$PWD/$compiler
  shift 2
fi
if (( $# > 1 )) || [[ $# == 1 && $1 != --optimized ]]; then
  echo 'Usage: verify/scalar-arrays.sh [--compiler FILE.wasm] [--optimized]' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  tools/bootstrap.sh --command "$compiler" lib/dx.wasm
fi
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
build() {
  "${run[@]}" --dir "$1::." --dir std::std "$compiler" --std-preopen --entry "$2.dx" build </dev/null
}
build verify scalar-array > "$work/driver.wasm"
build tools unpack-builds > "$work/unpack.wasm"
cp -R verify/scalar-array/. "$work/"
driver() {
  "${run[@]}" --dir "$work::." "$work/driver.wasm" "$@"
}
driver sources > "$work/names"
names=()
while read -r name; do names+=("$name"); done < "$work/names"
"${run[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry classify.dx module -- --batch "${names[@]/%/.dx}" |
  "${run[@]}" --dir "$work::." "$work/unpack.wasm" classify.wasm "${names[@]/%/.wasm}"
if [[ ${1-} == --optimized ]]; then
  for name in "${names[@]}"; do
    wasm-opt "$work/$name.wasm" -O3 --enable-gc --enable-reference-types \
      --enable-multivalue --enable-tail-call --enable-bulk-memory --enable-simd \
      --enable-mutable-globals --enable-sign-ext --enable-nontrapping-float-to-int \
      --enable-extended-const --enable-exception-handling -o "$work/opt-$name.wasm"
  done
fi
driver script "$@" > "$work/arrays.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/arrays.wast"
driver report

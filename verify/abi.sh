#!/usr/bin/env bash
# Checks array and enum links and casts across separately compiled modules.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/abi.sh {all|scalar-arrays|nominal-enums} [--compiler FILE.wasm] [--optimized]' >&2
  exit 2
}
case ${1-} in
  all) suites=(nominal-enums scalar-arrays) ;;
  nominal-enums|scalar-arrays) suites=("$1") ;;
  *) usage ;;
esac
selection=$1
shift
compiler=
if [[ ${1-} == --compiler && -f ${2-} ]]; then
  compiler=$2
  [[ $compiler == /* ]] || compiler=$PWD/$compiler
  shift 2
fi
if (( $# > 1 )) || [[ $# == 1 && $1 != --optimized ]]; then
  usage
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'wait; rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  tools/bootstrap.sh --command "$compiler" lib/dx.wasm
fi
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
build() {
  "${run[@]}" --dir "$1::." --dir std::std "$compiler" --std-preopen --entry "$2.dx" build </dev/null
}
build tools unpack-builds > "$work/unpack.wasm" &
unpack=$!
build verify abi > "$work/driver.wasm" &
app=$!
driver() {
  "${run[@]}" --dir "$work::." "$work/driver.wasm" "$@"
}
optimized=${1-}
compile_group() {
  local dir=$1 name
  shift
  local -a names=("$@")
  shift
  "${run[@]}" --dir "$dir::." --dir std::std "$compiler" --std-preopen --entry "${names[0]}.dx" module -- --batch "${@/%/.dx}" |
    "${run[@]}" --dir "$work::." "$work/unpack.wasm" "${names[@]/%/.wasm}"
  if [[ $optimized == --optimized ]]; then
    for name in "${names[@]}"; do
      case $name in classify|marked|local|specialized) continue ;; esac
      BINARYEN_CORES=1 wasm-opt "$work/$name.wasm" -O3 --enable-gc --enable-reference-types \
        --enable-multivalue --enable-tail-call --enable-bulk-memory --enable-simd \
        --enable-mutable-globals --enable-sign-ext --enable-nontrapping-float-to-int \
        --enable-extended-const --enable-exception-handling -o "$work/opt-$name.wasm"
    done
  fi
}
wait "$unpack"
jobs=()
if [[ $selection != scalar-arrays ]]; then
  cp verify/nominal-enum/*.wast "$work/"
  for root in verify/nominal-enum/*/; do
    names=()
    for path in "$root"*.dx; do
      name=${path##*/}
      names+=("${name%.dx}")
    done
    compile_group "$root" "${names[@]}" &
    jobs+=("$!")
  done
fi
wait "$app"
if [[ $selection != nominal-enums ]]; then
  cp -R verify/scalar-array/. "$work/"
  driver scalar-arrays sources > "$work/names"
  names=(classify)
  while read -r name; do names+=("$name"); done < "$work/names"
  compile_group "$work" "${names[@]}"
fi
for pid in "${jobs[@]}"; do wait "$pid"; done
for suite in "${suites[@]}"; do
  driver "$suite" script "$@" > "$work/$suite.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/$suite.wast"
  driver "$suite" report
done

#!/usr/bin/env bash
# Checks typed links, casts and calling conventions across separately compiled modules.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/abi.sh {all|scalar-arrays|nominal-enums|nominal-records|phantom|multi-value|callback-adapters|callbacks} [--compiler FILE.wasm] [--optimized]' >&2
  exit 2
}
case ${1-} in
  all) suites=(callbacks callback-adapters multi-value phantom nominal-records nominal-enums scalar-arrays) ;;
  nominal-enums|nominal-records|phantom|multi-value|callback-adapters|callbacks|scalar-arrays) suites=("$1") ;;
  *) usage ;;
esac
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
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-abi.XXXXXXXX")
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
optimize() {
  local name
  if [[ $optimized == --optimized ]]; then
    for name in "$@"; do
      case $name in pattern-resume|classify|marked|local|specialized|point-local|case-continuation|case-size-*|ring-nested|size-bool|size-i32) continue ;; esac
      BINARYEN_CORES=1 wasm-opt "$work/$name.wasm" -O3 --enable-gc --enable-reference-types \
        --enable-multivalue --enable-tail-call --enable-bulk-memory --enable-simd \
        --enable-mutable-globals --enable-sign-ext --enable-nontrapping-float-to-int \
        --enable-extended-const --enable-exception-handling -o "$work/opt-$name.wasm"
    done
  fi
}
compile_group() {
  local dir=$1 first=$2 name
  shift 2
  # Batch unpacking writes into a shared directory, so claim each stem under noclobber first.
  for name in "$first" "$@"; do
    if ! : > "$work/$name.claim"; then
      echo "Duplicate ABI fixture $name in $dir" >&2
      return 1
    fi
  done
  local -a command=("${run[@]}" --dir "$dir::." --dir std::std "$compiler" --std-preopen --entry "$first.dx" module)
  if (( $# )); then
    "${command[@]}" -- --batch "${@/%/.dx}" |
      "${run[@]}" --dir "$work::." "$work/unpack.wasm" "$first.wasm" "${@/%/.wasm}"
  else
    "${command[@]}" > "$work/$first.wasm"
  fi
  optimize "$first" "$@"
}
start_group() {
  local root=$1 path name
  local -a names=()
  for path in "$root"/*.dx; do
    name=${path##*/}
    [[ $name != line-index.dx ]] || continue
    names+=("${name%.dx}")
  done
  compile_group "$root" "${names[@]}" &
  jobs+=("$!")
}
start_groups() {
  local root
  cp "$1"/*.wast "$work/"
  for root in "$1"/*/; do
    [[ $root != */arrays/ ]] || continue
    start_group "$root"
  done
}
generated() {
  local suite=$1 dir=$2 name
  shift 2
  local -a names=("$@")
  "${run[@]}" --dir "$dir::." "$work/driver.wasm" "$suite" sources > "$work/$suite.names"
  while read -r name; do names+=("$name"); done < "$work/$suite.names"
  compile_group "$dir" "${names[@]}"
}
wait "$unpack"
jobs=()
for suite in "${suites[@]}"; do
  case $suite in
    callbacks)
      cp verify/callback/*/*.wast "$work/"
      start_group verify/callback/dispatch
      ;;
    callback-adapters)
      cp verify/callback-adapter/*.wast "$work/"
      start_group verify/callback-adapter
      ;;
    multi-value)
      cp verify/multi-value/*/*.wast "$work/"
      start_group verify/multi-value/boxed
      start_group verify/multi-value/split
      ;;
    phantom) start_group verify/phantom/cases ;;
    nominal-enums) start_groups verify/nominal-enum ;;
    nominal-records)
      start_groups verify/nominal-record
      cp -R verify/nominal-record/arrays/. "$work/"
      ;;
    scalar-arrays) cp -R verify/scalar-array/. "$work/" ;;
  esac
done
wait "$app"
for suite in "${suites[@]}"; do
  case $suite in
    callbacks)
      for group in signature shape closure pattern; do
        cp -R "verify/callback/$group" "$work/"
        generated "$group" "$work/$group" &
        jobs+=("$!")
      done
      ;;
    phantom)
      for group in maker reader tags; do
        cp -R "verify/phantom/$group" "$work/$group"
        generated "$group" "$work/$group" &
        jobs+=("$!")
      done
      ;;
    nominal-records)
      driver "$suite" marked | wasm-tools parse - -o "$work/point-assembled.wasm"
      optimize point-assembled
      generated "$suite" "$work" &
      jobs+=("$!")
      ;;
    multi-value)
      generated "$suite" "$work" &
      jobs+=("$!")
      ;;
    scalar-arrays)
      generated "$suite" "$work" classify &
      jobs+=("$!")
      ;;
  esac
done
for pid in "${jobs[@]}"; do wait "$pid"; done
verify_suite() {
  local suite=$1
  shift
  driver "$suite" script "$@" > "$work/$suite.wast"
  local features=gc=y,function-references=y,tail-call=y,exceptions=y
  # Only the continuation script needs stack switching, which Wasmtime 48 rejects on ARM64.
  if [[ $suite == continuation ]]; then
    case $MACHTYPE in
      arm64-*|aarch64-*)
        wasm-tools validate --features stack-switching "$work/pattern-resume.wasm"
        echo 'Skipped callback continuations because Wasmtime cannot run them on ARM64'
        return
        ;;
      *) features+=,stack-switching=y ;;
    esac
  fi
  wasmtime wast -W "$features" "$work/$suite.wast"
}
jobs=()
for suite in "${suites[@]}"; do
  verify_suite "$suite" "$@" &
  jobs+=("$!")
  if [[ $suite == callbacks ]]; then
    for group in signature-i32 signature-bool signature-unit shape closure continuation; do
      verify_suite "$group" "$@" &
      jobs+=("$!")
    done
  elif [[ $suite == phantom ]]; then
    verify_suite compact "$@" &
    jobs+=("$!")
  fi
done
for pid in "${jobs[@]}"; do wait "$pid"; done
driver report "${suites[@]}"

#!/usr/bin/env bash
# Checks integer proofs and replays each negative control in Wasmtime.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/integer.sh [--compiler FILE.wasm] [--optimized]' >&2
  exit 2
}
compiler=
if [[ ${1-} == --compiler && -f ${2-} ]]; then
  compiler=$2
  [[ $compiler == /* ]] || compiler=$PWD/$compiler
  shift 2
fi
if (( $# > 1 )) || [[ $# == 1 && $1 != --optimized ]]; then usage; fi
cd -- "$(dirname -- "$0")/.."
root=$PWD
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-integer.XXXXXXXX")
trap 'wait; rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
export DX_CACHE_DIR="$work/cache"
(
  cd verify/integer
  "$root/dx" build --compiler "$compiler" --workspace "$root" --target verify -o "$work/integer.wasm"
) &
component=$!
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728)
build() {
  "${run[@]}" --dir "$1::." --dir std::std "$compiler" --std-preopen --entry "$2.dx" build </dev/null
}
build tools unpack-builds > "$work/unpack.wasm" &
unpack=$!
build verify integer-proof > "$work/driver.wasm"
driver() {
  "${run[@]}" --dir "$work::." "$work/driver.wasm" "$@"
}
driver sources > "$work/names"
names=()
while read -r name; do names+=("$name"); done < "$work/names"
rest=("${names[@]:1}")
wait "$unpack"
"${run[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "${names[0]}.dx" module -- --batch "${rest[@]/%/.dx}" |
  "${run[@]}" --dir "$work::." "$work/unpack.wasm" "${names[@]/%/.wasm}"
driver plan "$@" > "$work/plan"
args=()
while read -r name target action; do
  path=$work/$name.wasm
  if [[ $name == opt-* ]]; then
    wasm-opt "$work/$target.wasm" -O3 --enable-multivalue --enable-tail-call --enable-gc --enable-reference-types -o "$path"
  fi
  wasm-tools validate "$path"
  args+=("$target" "$path")
  if [[ $action == mutate ]]; then
    mutant=$work/$name-mutant.wasm
    wasm-tools print "$path" | driver alter "$target" | wasm-tools parse - -o "$mutant"
    wasm-tools validate "$mutant"
    args+=("$target" "$mutant")
  fi
done < "$work/plan"
wait "$component"
cargo run --quiet --locked -p dx-solver -- --allow-solver "$work/integer.wasm" "${args[@]}" |
  driver verify "$@" > "$work/report"
wasmtime wast "$work/replay.wast"
cat "$work/report"

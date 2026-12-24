#!/usr/bin/env bash
# Runs the checker-only effect models through standalone source inspections.
set -euCo pipefail
unset CDPATH DX_COMPILER
usage() {
  echo 'Usage: verify/effect.sh [--compiler FILE.wasm] [--model NAME ...]' >&2
  exit 2
}
compiler=
models=()
while (( $# )); do
  case $1 in
    --compiler)
      [[ -z $compiler && -f ${2-} ]] || usage
      compiler=$2
      [[ $compiler == /* ]] || compiler=$PWD/$compiler
      ;;
    --model)
      [[ -n ${2-} ]] || usage
      models+=("$2")
      ;;
    *) usage ;;
  esac
  shift 2
done
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'wait; rm -rf -- "$work"' EXIT
if [[ -z $compiler ]]; then
  compiler=$work/dx.wasm
  ./dx build --compiler lib/dx.wasm compiler/lookup.dx -o "$compiler"
fi
run=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=33554432)
"${run[@]}" --dir verify::. --dir std::std "$compiler" --std-preopen --entry effect-check.dx build > "$work/driver.wasm"
"${run[@]}" --dir compiler::. "$work/driver.wasm" select "${models[@]}" > "$work/models"
check() {
  local name=$1
  "${run[@]}" --dir "$work::." "$work/driver.wasm" prepare "$name" > "$work/$name.requests"
  "${run[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "$name.dx" session -- --batch "$name.dx" \
    < "$work/$name.requests" | "${run[@]}" --dir "$work::." "$work/driver.wasm" check "$name"
}
programs=0
jobs=()
while read -r name count; do
  programs=$((programs + count))
  check "$name" </dev/null > "$work/$name.log" &
  jobs+=("$!")
done < "$work/models"
for pid in "${jobs[@]}"; do wait "$pid"; done
while read -r name count; do cat "$work/$name.log"; done < "$work/models"
echo "Verified $programs programs across ${#jobs[@]} models with 0 executions of 0 Wasm modules"

#!/usr/bin/env bash
# Runs effect models through standalone source inspections.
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
  local name=$1 count=$2 mode=$3 denied runs
  "${run[@]}" --dir "$work::." "$work/driver.wasm" prepare "$name" > "$work/$name.requests"
  "${run[@]}" --dir "$work::." --dir std::std "$compiler" --std-preopen --entry "$name.dx" session -- --batch "$name.dx" \
    < "$work/$name.requests" | "${run[@]}" --dir "$work::." "$work/driver.wasm" check "$name" > "$work/$name.counts"
  read -r denied runs < "$work/$name.counts"
  echo "Host effect model ($name) agreed on $((count - denied)) accepted and $denied rejected programs"
  if [[ $mode == run ]]; then
    bash verify/effect-replay.sh run "$work" "$work/$name.dx.jsonl" "$count" "$runs"
    echo "Matched results and host calls in $count Wasm modules over $runs executions ($name)"
  fi
}
programs=0
modules=0
executions=0
jobs=()
while read -r name count mode; do
  programs=$((programs + count))
  if [[ $mode == run ]]; then
    if (( modules == 0 )); then bash verify/effect-replay.sh prepare-run "$work" "$compiler" </dev/null; fi
    modules=$((modules + count))
  fi
  check "$name" "$count" "$mode" </dev/null > "$work/$name.log" &
  jobs+=("$!")
done < "$work/models"
for pid in "${jobs[@]}"; do wait "$pid"; done
while read -r name count mode; do
  read -r denied runs < "$work/$name.counts"
  executions=$((executions + runs))
  cat "$work/$name.log"
done < "$work/models"
echo "Verified $programs programs across ${#jobs[@]} models with $executions executions of $modules Wasm modules"

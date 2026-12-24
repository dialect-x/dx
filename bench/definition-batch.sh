#!/usr/bin/env bash
# Binds the adapters by position so paths never become dX source.
set -euCo pipefail
if (( $# == 0 )); then
  echo 'Usage: bench/definition-batch.sh ADAPTER.wasm ...' >&2
  exit 2
fi
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
cp "$repo/bench/definition-batch.dx" "$repo/bench/sample.dx" "$work/"
imports=()
queries=()
{
  echo '(import definition-batch :as batch)'
  echo '(import std/result)'
  for path in "$@"; do
    index=${#queries[@]}
    imports+=(--preload "adapter$index=$path")
    queries+=("prepare$index")
    printf '; Prepares a snapshot with adapter %d.\n' "$index"
    printf '(import/fn prepare%d "adapter%d" "prepare-queries" [text/T (array/T text/T) (array/T text/T)] (result/T batch/Query text/T))\n' "$index" "$index"
  done
  echo '; Measures all supplied adapters in alternating order.'
  printf '(fn main [] unit/T (batch/run (array/literal batch/Prepare %s)))\n' "${queries[*]}"
} > "$work/driver.dx"
"$repo/dx" build "$work/driver.dx" -o "$work/driver.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  "${imports[@]}" "$work/driver.wasm" "$@"

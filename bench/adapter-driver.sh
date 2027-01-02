#!/usr/bin/env bash
# Binds the adapters by position so paths never become dX source.
set -euCo pipefail
unset CDPATH
driver=$1
shift
files=()
case $driver in
  definition-batch) export_name=prepare-queries; reply=Query ;;
  rename) export_name=prepare-renames; reply=Preview ;;
  snapshot-edit)
    export_name=prepare-editor; reply=Editor
    files=(0)
    if [[ ${1-} == --extra-files ]]; then
      if (( $# < 3 )); then echo "Usage: bench/snapshot-edit.sh --extra-files COUNT ADAPTER.wasm ..." >&2; exit 2; fi
      files=("$2")
      shift 2
    fi ;;
  *) exit 2 ;;
esac
if (( $# == 0 )); then
  echo "Usage: bench/$driver.sh ADAPTER.wasm ..." >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-adapter-driver.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
cp "$repo/bench/$driver.dx" "$repo/bench/sample.dx" "$work/"
if [[ $driver == snapshot-edit ]]; then cp "$repo/bench/rename.dx" "$work/"; fi
imports=()
queries=()
{
  echo "(import $driver :as batch)"
  echo '(import std/result)'
  for path in "$@"; do
    index=${#queries[@]}
    imports+=(--preload "adapter$index=$path")
    queries+=("prepare$index")
    printf '; Prepares a snapshot with adapter %d.\n' "$index"
    printf '(import/fn prepare%d "adapter%d" "%s" [text/T (array/T text/T) (array/T text/T)] (result/T batch/%s text/T))\n' "$index" "$index" "$export_name" "$reply"
  done
  echo '; Measures all supplied adapters in alternating order.'
  printf '(fn main [] unit/T (batch/run (array/literal batch/Prepare %s)))\n' "${queries[*]}"
} > "$work/driver.dx"
"$repo/dx" build "$work/driver.dx" -o "$work/driver.wasm"
grants=()
if [[ $driver == rename || $driver == snapshot-edit ]]; then
  dirs=(std)
  if [[ $driver == rename ]]; then dirs+=(tools compiler); fi
  for dir in "${dirs[@]}"; do
    grants+=(--dir "$repo/$dir::$dir")
    (cd "$repo" && find "$dir" -type f -name '*.dx' ! -name '*.test.dx' -print0) > "$work/$dir.files"
    while IFS= read -r -d '' file; do files+=("$file"); done < "$work/$dir.files"
  done
  if [[ $driver == snapshot-edit ]]; then grants+=(--dir "$repo/tests/fixtures/cli::app"); fi
fi
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  "${imports[@]}" ${grants[@]+"${grants[@]}"} "$work/driver.wasm" "$@" ${files[@]+"${files[@]}"}

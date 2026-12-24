#!/usr/bin/env bash
# Starts the resident evaluator only when the fresh process measurements finish.
set -euCo pipefail
args=("$@")
if [[ ${1-} == --import && ${2-} == std/path ]]; then shift 2; fi
if ! (( $# == 0 )) && ! [[ $# == 1 && $1 == --type ]] &&
    ! [[ $# == 2 && $1 == --timeout && $2 =~ ^[1-9][0-9]*$ ]]; then
  echo 'Usage: bench/eval.sh [--import std/path] [--type | --timeout MS]' >&2
  exit 2
fi
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
if [[ -z ${DX_COMPILER-} ]]; then
  tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm
  export DX_COMPILER="$work/compiler.wasm"
fi
export DX_CACHE_DIR=${DX_CACHE_DIR:-$work/cache} TMPDIR="$work"
mkfifo "$work/replies"
./dx run --allow-clock --write-dir "$work" --allow-run "$PWD/dx" \
  --env PATH --env TMPDIR --env DX_COMPILER --env DX_CACHE_DIR \
  bench/eval.dx "$PWD/dx" "${args[@]}" <"$work/replies" | {
    read -r start && [[ $start == start ]] || exit 1
    exec ./dx eval "${args[@]}" --stdio
  } >"$work/replies"
cat "$work/report"

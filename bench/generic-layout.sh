#!/usr/bin/env bash
# Binds one check function per adapter while keeping filenames out of generated source.
set -euCo pipefail
unset CDPATH
suite=layouts
case ${1-} in
  --receivers|--derivations) suite=${1#--}; shift ;;
esac
if (( $# == 0 )); then
  echo 'Usage: bench/generic-layout.sh [--receivers | --derivations] ADAPTER.wasm ...' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-generic-layout.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
imports=()
checks=()
{
  echo '(import generic-layout)'
  echo '(import std/result)'
  for path in "$@"; do
    index=${#checks[@]}
    imports+=(--preload "adapter$index=$path")
    checks+=("check$index")
    printf '; Checks a fresh snapshot with adapter %d.\n' "$index"
    printf '(import/fn check%d "adapter%d" "check-files" [text/T (array/T text/T) (array/T text/T)] (result/T text/T text/T))\n' "$index" "$index"
  done
  echo '; Runs each adapter in the supplied order.'
  printf '(fn main [] unit/T (generic-layout/run (array/literal generic-layout/Check %s) :suite "%s"))\n' "${checks[*]}" "$suite"
} > "$work/driver.dx"
repo=$(cd -- "$(dirname -- "$0")/.." && pwd)
cp "$repo/bench/generic-layout.dx" "$repo/bench/sample.dx" "$work/"
"$repo/dx" build "$work/driver.dx" -o "$work/driver.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864 \
  "${imports[@]}" "$work/driver.wasm" "$@"

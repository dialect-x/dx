#!/usr/bin/env bash
# Pins one command and isolates the launchers' command caches.
set -euCo pipefail
usage() {
  echo 'Usage: bench/warm-run.sh [--compiler FILE] [--runs-only] [--streams] [--grants] [COUNT [BASELINE]]' >&2
  exit 2
}
compiler=${DX_COMPILER-}
full=yes streams=no grants=no
args=()
while (( $# )); do
  case $1 in
    --compiler) (( $# >= 2 )) || usage; compiler=$2; shift ;;
    --compiler=*) compiler=${1#*=} ;;
    --runs-only) full=no ;;
    --streams) streams=yes ;;
    --grants) grants=yes ;;
    -*) usage ;;
    *) args+=("$1") ;;
  esac
  shift
done
count=${args[0]-15}
(( ${#args[@]} <= 2 )) && [[ $count =~ ^[1-9][0-9]*$ ]] || usage
baseline=
if (( ${#args[@]} == 2 )); then
  baseline=$(realpath -- "${args[1]}")
  [[ -f $baseline && -x $baseline ]] || usage
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-bench.XXXXXXXX")
work=$(cd -- "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
if [[ -n $compiler ]]; then cp -- "$compiler" "$work/compiler.wasm"; fi
cd -- "$(dirname -- "$0")/.."
if [[ ! -f $work/compiler.wasm ]]; then tools/bootstrap.sh --command "$work/compiler.wasm" lib/dx.wasm; fi
export DX_COMPILER="$work/compiler.wasm" TMPDIR="$work" DX_CACHE_DIR="$work/current" DX_BENCH_VALUE=hello
runtime=$(type -P wasmtime)
hash=$(type -P sha256sum || type -P shasum)
source bench/host.sh
if [[ $grants == yes ]]; then
  mkdir "$work/grant dir"
  : >"$work/grant dir/hello"
fi
if [[ $full == yes ]]; then
  printf '%s\n' '(fn main [] unit/T ())' >"$work/empty.dx"
  ./dx build "$work/empty.dx" -o "$work/empty.wasm"
fi
root=$PWD
launcher="$root/dx"
if [[ -n $baseline ]]; then
  # Run both launchers outside their own checkout so they resolve their roots the same way.
  launcher=/usr/bin/env
  cd -- "$work"
fi
"$root/dx" run --allow-clock --write-dir "$work" --allow-run "$launcher" --allow-run "$runtime" --allow-run "$hash" \
  --env PATH --env HOME --env DX_CACHE_DIR --env DX_COMPILER --env TMPDIR --env DX_BENCH_VALUE \
  --env WASMTIME_C_API --env LD_LIBRARY_PATH \
  "$root/bench/warm-run.dx" "$work" "$root/dx" "$baseline" "$runtime" "$hash" "$count" "$full" "$streams" "$grants" \
  "$os" "$(uname -n)" "$arch" "$cpu" "$("$runtime" --version)"

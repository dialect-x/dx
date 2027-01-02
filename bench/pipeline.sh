#!/usr/bin/env bash
# Links the selected adapters and runs the generated boundary modules in Wasmtime.
set -euCo pipefail
if (( $# < 2 )); then
  echo 'Usage: bench/pipeline.sh COMMAND.wasm ADAPTER.wasm [BASELINE.wasm ...]' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-pipeline.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cp -- "$1" "$work/command.wasm"
shift
adapters=()
i=0
for path in "$@"; do
  if [[ $path != /* ]]; then path=$PWD/$path; fi
  adapters+=(--preload "adapter$i=$path")
  i=$((i+1))
done
cd -- "$(dirname -- "$0")/.."
export DX_COMPILER="$work/command.wasm" DX_CACHE_DIR="$work/cache" TMPDIR="$work"
mkdir "$work/programs"
cp bench/{pipeline,pipeline-case,sample}.dx "$work/"
{
  echo '(import pipeline)'
  echo '(import std/result)'
  hosts=()
  for (( i=0; i<$#; i++ )); do
    printf '; Checks a new snapshot.\n(import/fn check%d "adapter%d" "check-files" [text/T (array/T text/T) (array/T text/T)] (result/T text/T text/T))\n' "$i" "$i"
    printf '; Opens selector queries.\n(import/fn open%d "adapter%d" "open-selections" [text/T (array/T text/T) (array/T text/T)] (result/T pipeline/Select text/T))\n' "$i" "$i"
    printf '; Builds a module.\n(import/fn build%d "adapter%d" "build-files" [text/T (array/T text/T) (array/T text/T) bool/T] (result/T byte-array/T text/T))\n' "$i" "$i"
    hosts+=("(new pipeline/Host check$i open$i build$i)")
  done
  echo '; Measures the adapters in rotated order.'
  printf '(fn main [] unit/T (pipeline/run (array/literal pipeline/Host %s)))\n' "${hosts[*]}"
} >"$work/driver.dx"
./dx build "$work/driver.dx" -o "$work/driver.wasm"
engine=(wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=67108864)
if [[ -n ${DX_BENCH_STACK-} ]]; then engine+=(-W "max-wasm-stack=$DX_BENCH_STACK"); fi
"${engine[@]}" --dir "$work/programs::." "${adapters[@]}" "$work/driver.wasm" >"$work/report"
modules=()
for source in "$work"/programs/*-*.dx; do
  name=${source##*/}
  ./dx build --module "$source" -o "$source.wasm"
  modules+=(--preload "${name%.dx}=$source.wasm")
done
./dx build "$work/programs/verify.dx" -o "$work/verify.wasm"
"${engine[@]}" "${modules[@]}" "$work/verify.wasm"
cat "$work/report"

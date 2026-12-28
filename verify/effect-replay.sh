#!/usr/bin/env bash
# Builds the shared replay tools or checks one generated model in a private workspace.
set -euCo pipefail
work=$2
run=(wasmtime run)
if [[ $OSTYPE == darwin* ]]; then run+=(-C native-unwind-info=n); fi
case $1 in
  prepare|prepare-run)
    build=("${run[@]}" -W gc=y,function-references=y,tail-call=y,exceptions=y --dir verify::. --dir std::std "$3" --std-preopen --entry)
    "${build[@]}" effect-host.dx module > "$work/effect-host.wasm"
    if [[ $1 == prepare ]]; then
      "${build[@]}" effect-witness.dx module > "$work/effect-witness.wasm"
    fi
    "${build[@]}" effect-replay.dx build > "$work/effect-replay.wasm"
    cp verify/effect-{environment,exchange}.wast "$work/"
    ;;
  run|witness)
    input=$3
    "${run[@]}" --dir "$work::." "$work/effect-replay.wasm" "$1" "${@:4}" < "$input" > "$input.wast"
    # Bound a mutant that loops before it reaches any import.
    replay=(wasmtime wast)
    if [[ $1 == witness ]]; then replay+=(-W fuel=10000000); fi
    "${replay[@]}" -C parallel-compilation=n,cache=n -O opt-level=0,regalloc-algorithm=single-pass "$input.wast"
    rm "$input" "$input.wast"
    ;;
  *) exit 2 ;;
esac

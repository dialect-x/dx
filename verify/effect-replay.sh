#!/usr/bin/env bash
# Builds the shared replay tools or checks one generated model in a private workspace.
set -euCo pipefail
work=$2
case $1 in
  prepare)
    ./dx build --compiler "$3" --module verify/effect-host.dx -o "$work/effect-host.wasm"
    ./dx build --compiler "$3" --module verify/effect-witness.dx -o "$work/effect-witness.wasm"
    ./dx build --compiler "$3" verify/effect-replay.dx -o "$work/effect-replay.wasm"
    cp verify/effect-{environment,exchange}.wast "$work/"
    ;;
  run|witness)
    input=$3
    wasmtime run --dir "$work::." "$work/effect-replay.wasm" "$1" "${@:4}" < "$input" > "$input.wast"
    # Bound a mutant that loops before it reaches any import.
    options=()
    if [[ $1 == witness ]]; then options=(-W fuel=10000000); fi
    wasmtime wast "${options[@]}" -C parallel-compilation=n,cache=n -O opt-level=0,regalloc-algorithm=single-pass "$input.wast"
    rm "$input" "$input.wast"
    ;;
  *) exit 2 ;;
esac

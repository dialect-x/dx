#!/usr/bin/env bash
# Exercises compile-time values through an installed launcher with no native build host.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -- "$1" && pwd -P)
source "$(dirname -- "$0")/../tools/scratch.sh"
work=$(scratch_directory scalar-stdin)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_CACHE_DIR=$work/cache
mkdir bin
if [[ $OSTYPE == linux* && $HOSTTYPE == x86_64 ]]; then
  [[ ! -e $root/lib/build-host ]] || false
  printf '%s\n' '#!/bin/sh' 'echo node >> "${0%/*}/calls"' 'exit 42' > bin/node
  chmod +x bin/node
  export PATH=$work/bin:$PATH
fi
dx=$root/dx
"$dx" build --module - > constant.wasm <<'DX'
(import std/text)
(fn compute [] i32/T (* 6 7))
(export/fn value [] i32/T (compile (compute)))
(export/fn enabled [] bool/T (compile (> 21 5)))
(export/fn large [] i64/T (compile (i64/literal "-9007199254740993")))
(export/fn label [] text/T (compile (text/format "🌍" (compile (+ 40 2)))))
DX
"$dx" build --module - > literal.wasm <<'DX'
(export/fn value [] i32/T 42)
(export/fn enabled [] bool/T true)
(export/fn large [] i64/T (i64/literal "-9007199254740993"))
(export/fn label [] text/T "🌍42")
DX
cmp constant.wasm literal.wasm

# A dependency can request evaluation even when the input has no compile form.
printf '%s\n' '(export/fn result [] i32/T (compile (+ 40 2)))' > prior.dx
printf '%s\n' '(import prior) (export/fn value [] i32/T (prior/result))' > entry
"$dx" build --workspace . --module - < entry > imported.wasm
printf '%s\n' '(export/fn result [] i32/T 42)' >| prior.dx
"$dx" build --workspace . --module - < entry > direct.wasm
cmp imported.wasm direct.wasm
"$dx" build - > command.wasm <<'DX'
(import std/cli)
(fn main [] unit/T (cli/println (compile (+ 40 2))))
DX
[[ $(wasmtime command.wasm) == 42 ]] || false

reject() {
  local status=0
  "$dx" build --module - > "$1.out" 2> "$1.err" || status=$?
  [[ $status == 1 && ! -s $1.out ]] || { echo "Unexpected $1 result ($status)" >&2; exit 1; }
  printf '%s\n' "<stdin>:$2" | diff -u - "$1.err"
}
reject trap '1:17: compile-time expression trapped' <<< '(fn a [] i32/T (compile (i32/div 1 0)))'
reject fuel '2:22: compile-time fuel exhausted' <<'DX'
(fn spin [] i32/T (spin))
(fn answer [] i32/T (compile (spin)))
DX

if [[ -x bin/node ]]; then
  # Control only the evaluator while the compiler and module validator use the real engine.
  ln -s "$(type -P wasmtime)" bin/engine
  cat > bin/wasmtime <<'SHIM'
#!/bin/bash
dir=${0%/*}
case " $* " in
  *' --preload expr=expression.wasm '*)
    if [[ -f $dir/slow ]]; then exec sleep 8; fi
    exec head -c 8192 /dev/zero ;;
  *) exec "$dir/engine" "$@" ;;
esac
SHIM
  chmod +x bin/wasmtime
  source='(fn a [] i32/T (compile (+ 1 2)))'
  reject overflow '1:17: compile-time output limit exceeded' <<< "$source"
  : > bin/slow
  reject timeout '1:17: compile-time evaluation timed out' <<< "$source"
  [[ ! -e bin/calls ]] || { echo 'Portable scalar build started Node' >&2; exit 1; }
fi

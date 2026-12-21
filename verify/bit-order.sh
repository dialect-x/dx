#!/usr/bin/env bash
set -Ceuo pipefail
cd -- "$(dirname -- "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-bit-order.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
DX_COMPILER=${DX_COMPILER:-$(node tools/local-compiler.mjs)}
export DX_COMPILER DX_CACHE_DIR="$work/cache"
runtime=(wasmtime run -W gc=y,function-references=y,tail-call=y "$work/proof.wasm")

./dx test verify/bit-order.test.dx tests/bit-order.test.dx
./dx build verify/bit-order.dx -o "$work/proof.wasm"

prove() {
  local size=$1 op=$2 path="$work/$1-$2"
  printf '(import std/i%s)\n(fn check [(x i%s/T)] i%s/T (i%s/%s x))\n' "$size" "$size" "$size" "$size" "$op" |
    ./dx build --module - -o "$path.wasm"
  wasm-tools validate "$path.wasm"
  wasm-tools print "$path.wasm" > "$path.wat"
  "${runtime[@]}" "$size" "$op" < "$path.wasm" | grep -Fx verified > /dev/null
  printf 'Verified i%s/%s\n' "$size" "$op"
}

for size in 32 64; do
  prove "$size" swap-bytes
  prove "$size" reverse-bits
done

change() {
  local file="$work/$3.wasm" status=0
  sed "$4" "$work/$1-$2.wat" > "$work/$3.wat"
  if cmp -s "$work/$1-$2.wat" "$work/$3.wat"; then
    printf 'Missing %s mutation\n' "$3" >&2
    exit 1
  fi
  wasm-tools parse "$work/$3.wat" -o "$file"
  wasm-tools validate "$file"
  "${runtime[@]}" "$1" "$2" < "$file" > "$file.out" 2> "$file.err" || status=$?
  if [[ $5 == verified ]]; then
    [[ $status == 0 && ! -s $file.err ]]
    cmp "$file.out" <(printf 'verified\n')
  else
    [[ $status == 1 && ! -s $file.out ]]
    cmp "$file.err" <(printf '%s\n' "$5")
  fi
  printf '%s produced %s\n' "$3" "$5"
}

wrong='incorrect bit order'
unknown='unsupported bit order module'
change 32 swap-bytes mask 's/i32.const 16711935$/i32.const 16711934/' "$wrong"
change 32 reverse-bits stale-local 's/local.get 1$/local.get 0/' "$wrong"
change 64 reverse-bits half 's/i64.const 32$/i64.const 33/' "$wrong"
change 64 swap-bytes signed 's/i64.extend_i32_u/i64.extend_i32_s/' "$unknown"
change 32 reverse-bits variable 's/i32.const 8$/local.get 0/' "$unknown"
change 32 swap-bytes overlap 's/i32.const 16711935$/i32.const 16712191/' "$unknown"
change 32 swap-bytes recursive 's/return_call 1$/return_call 0/' "$unknown"
change 32 reverse-bits trap 's/return_call 1$/unreachable/' "$unknown"
change 32 swap-bytes masked-rotate 's/i32.const 8$/i32.const 40/' verified
change 64 reverse-bits masked-shift 's/i64.const 32$/i64.const 96/' verified

replay() {
  local actual
  actual=$(wasmtime run -W tail-call=y --invoke check "$work/$1.wasm" "$2" 2> "$work/$1.err.log") ||
    { cat "$work/$1.err.log" >&2; exit 1; }
  [[ $actual == "$3" ]]
  printf '%s returned %s for %s\n' "$1" "$actual" "$2"
}

replay 32-swap-bytes 16777216 1
replay mask 16777216 0
replay 32-reverse-bits 4 536870912
replay stale-local 4 268435456
replay 64-reverse-bits 1 -9223372036854775808
replay half 1 0

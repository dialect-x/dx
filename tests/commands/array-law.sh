#!/usr/bin/env bash
# Checks actual library calls and validated counterexamples through the dX verifier.
set -Ceuo pipefail
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-array-law.XXXXXXXX")
trap 'rm -r -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
optimized=false
if [[ ${1-} == --optimized ]]; then optimized=true; shift; fi
if (( $# )); then echo 'Usage: bash tests/commands/array-law.sh [--optimized]' >&2; exit 2; fi

./dx build verify/array-law.dx -o "$work/verify.wasm"
verify() {
  wasmtime run -W gc=y,function-references=y,tail-call=y "$work/verify.wasm" <"$1"
}

accept() {
  wasm-tools validate "$1"
  verify "$1" | cmp - <(printf '%s\n' 'array/prepend verified')
}

reject() {
  local file=$1 status=0
  wasm-tools validate "$file"
  verify "$file" >"$file.out" 2>"$file.err" || status=$?
  [[ $status == 1 && ! -s $file.out ]] || false
  cmp "$file.err" <(printf '%s\n' 'array/prepend not verified')
}

client() {
  local name=$1 type=$2 body=$3
  cat >"$work/$name.dx" <<DX
(import std/array)

(export/fn check [(item $type) (items (array/T $type))] (array/T $type)
  $body)
DX
  ./dx build --module "$work/$name.dx" -o "$work/$name.wasm"
}

library() {
  client "$1" "$2" '(array/prepend item items)'
  accept "$work/$1.wasm"
  if $optimized; then
    wasm-opt --all-features --disable-custom-descriptors -O3 "$work/$1.wasm" -o "$work/$1.opt.wasm"
    accept "$work/$1.opt.wasm"
  fi
}

library integer i32/T
library wide i64/T
library single f32/T
library double f64/T
library text text/T
library nullable '(Nullable text/T)'

# An exported Boolean parameter normalizes nonzero i32 inputs to one.
client normalized bool/T '(array/prepend item items)'
reject "$work/normalized.wasm"
client alias i32/T 'items'
reject "$work/alias.wasm"
client zero i32/T '(array/prepend 0 items)'
reject "$work/zero.wasm"
client write i32/T '(let out (array/prepend item items)
    (do (array/set items 0 item) out))'
reject "$work/write.wasm"
client wrong i32/T '(let out (array/repeat item (+ 1 (array/length items)))
    (do (array/copy out 0 items 0 (array/length items)) out))'
reject "$work/wrong.wasm"
echo 'Verified six array/prepend clients and rejected five validated alternatives'

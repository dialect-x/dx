#!/usr/bin/env bash
set -euC -o pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
./dx build support/app/median.dx -o "$work/median.wasm"
./dx build tests/median.dx -o "$work/expected.wasm"
wasmtime "$work/expected.wasm" > "$work/input"
: > "$work/empty"

# Compare complete streams, including partial output before a bad line.
check() {
  local status=0
  wasmtime run -W timeout=15s "$work/median.wasm" "$1" < "$work/$2" > "$work/$2-$1.out" 2> "$work/$2-$1.err" || status=$?
  diff -u "$work/$3" "$work/$2-$1.out"
  diff -u "$work/${4:-empty}" "$work/$2-$1.err"
  [[ $status == "${5:-0}" ]]
}

for width in 1 2 3 32 127 770 771; do
  wasmtime "$work/expected.wasm" "$width" > "$work/want-$width"
  check "$width" input "want-$width"
done
printf '7\n1\ninvalid\n' > "$work/bad"
printf '1\n' > "$work/partial"
printf 'invalid integer on line 3\n' > "$work/error"
check 2 bad partial error 1
check 1 empty empty

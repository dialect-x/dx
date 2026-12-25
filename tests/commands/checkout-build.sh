#!/usr/bin/env bash
# Checks publication and recovery from a bad edit with one portable build worker.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" && (( BASH_VERSINFO >= 5 )) || exit 0
source "$repo/tests/commands/query-fixture.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
printf 'build\n' >valid.requests
printf '{"ok":true}\n' >valid.expected
printf 'build\n' >broken.requests
printf '{"ok":false,"diagnostic":"%s/lib.dx:1:21: function result expects i32/T, got bool/T"}\n' "$work" >broken.expected
change() {
  printf '(fn answer [] i32/T %s)\n' "$1" >lib.dx
  touch -d @1 lib.dx
}
answer() {
  wasm-tools validate "$output"
  wasmtime run --invoke answer "$output" 2>invoke.err >actual
  printf '%s\n' "$1" | cmp - actual
}
exercise() {
  local output=$1
  shift
  change '(compile (+ 40 2))'
  start_session "$query_dx" build "$@" --module --stdio lib.dx -o "$output"
  check_replies valid
  answer 42
  cp "$output" saved
  change false
  check_replies broken
  cmp saved "$output"
  change '(compile (+ 40 3))'
  check_replies valid
  answer 43
  stop_session
  [[ ! -e node-called && ! -e lib/session-line.wasm ]]
}
exercise 'answer file.wasm'
exercise answer.wat --compiler "$compiler"

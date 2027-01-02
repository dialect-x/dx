#!/usr/bin/env bash
# Checks publication and recovery from a bad edit with one portable build worker.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" || exit 0
source "$repo/tests/commands/query-fixture.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
printf 'build\n' >valid.requests
printf '{"ok":true}\n' >valid.expected
printf 'build\n' >broken.requests
printf '{"ok":false,"diagnostic":"%s/lib.dx:1:28: function result expects i32/T, got bool/T"}\n' "$work" >broken.expected
change() {
  printf '(export/fn answer [] i32/T %s)\n' "$1" >lib.dx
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
  [[ ! -e node-called && ! -e lib/session-line.wasm ]] || false
}
exercise 'answer file.wasm'
exercise answer.wat --compiler "$compiler"

# A new dependency has no inode yet and can be replaced many times before saving.
mkdir shop
ln -s shop alias
printf '%s\n' '(import price)' '(export/fn answer [] i32/T (price/value))' >shop/quote.dx
draft='build-import "price.dx" "(export/fn value [] i32/T (compile (+ 40 2)))"'
ok='{"ok":true}'
preview() {
  local output=$1
  shift
  start_session "$query_dx" build "$@" --module --stdio shop/quote.dx -o "$output"
  printf '%s\r' "$draft" >&3
  expect_line "$ok"
  answer 42
  printf '\n%s\n' 'build-import "price.dx" "; new\n(export/fn value [] i32/T (compile (+ 40 3)))"' >&3
  expect_line "$ok"
  answer 43
  cp "$output" last
  printf '%s\n' 'build-import "price.dx" "(export/fn value [] bool/T false)"' >&3
  expect_line "{\"ok\":false,\"diagnostic\":\"$work/shop/quote.dx:2:28: function result expects i32/T, got bool/T\"}"
  printf '%s\n' "$draft -once" >&3
  expect_line '{"ok":false,"diagnostic":"unexpected text after the import source"}'
  printf 'build-import "price.dx" "\0007"\n' >&3
  expect_line '{"ok":false,"diagnostic":"expected a JSON string containing the import source"}'
  cmp last "$output"
  [[ ! -e shop/price.dx ]] || false
  printf '%s\n' '(export/fn value [] i32/T 44)' >shop/price.dx
  printf 'build\n' >&3
  expect_line "$ok"
  answer 44
  printf '%s\n' "$draft" >&3
  expect_line "$ok"
  answer 42
  printf 'build\n' >&3
  expect_line "$ok"
  answer 44
  stop_session
  printf '%s\n' '(export/fn value [] i32/T 44)' | cmp - shop/price.dx
  rm shop/price.dx
  printf '%s\n' "$draft" | "$query_dx" build "$@" --module --stdio shop/quote.dx -o alias/price.dx >rejected
  printf '{"ok":false,"diagnostic":"Invalid output path: alias/price.dx"}\n' | cmp - rejected
  [[ ! -e shop/price.dx && ! -e node-called ]] || false
}
preview draft.wasm

# Looking for a cached compiler behind the output must not open a named pipe.
mkdir -p loose "$DX_CACHE_DIR/dx-compiler-v1"
printf '(fn main [] unit/T ())\n' >loose/command.dx
mkfifo loose/pipe
for kind in plain mapped; do
  arguments=()
  if [[ $kind == mapped ]]; then arguments=(--source-map); fi
  status=0
  timeout 30 "$query_dx" build "${arguments[@]}" loose/command.dx -o loose/pipe </dev/null >|rejected 2>&1 || status=$?
  printf 'Invalid output path: loose/pipe\n' | diff -u - rejected
  [[ $status == 2 && -p loose/pipe ]] || false
done

# A new artifact follows the caller's creation mask and a replacement keeps its permissions.
for kind in plain mapped; do
  arguments=()
  if [[ $kind == mapped ]]; then arguments=(--source-map); fi
  (umask 027; "$query_dx" build "${arguments[@]}" loose/command.dx -o "loose/$kind.wasm" </dev/null)
  [[ -z $(find "loose/$kind.wasm" ! -perm 640) ]] || false
done
[[ $(find loose/mapped.wasm.map -perm 640) == loose/mapped.wasm.map ]] || false
chmod 604 loose/plain.wasm
printf '(fn main [] unit/T (trap))\n' >loose/command.dx
"$query_dx" build loose/command.dx -o loose/plain.wasm </dev/null
[[ -z $(find loose/plain.wasm ! -perm 604) ]] || false

# An old checkout publisher cannot forward drafts and must never receive the first request.
printf '%s\n' '#!/usr/bin/env bash' '[[ $1 == --supports-build-import ]] || touch old-host-called' 'exit 2' >lib/build-host
chmod +x lib/build-host
preview draft.wat --compiler "$compiler"
[[ ! -e old-host-called ]] || false

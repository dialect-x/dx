#!/usr/bin/env bash
# Rechecks a library and its source positions across edits without a native host.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" && (( BASH_VERSINFO >= 5 )) || exit 0
source "$repo/tests/commands/query-fixture.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
mkdir consumer provider
printf '%s\n' '(library "app" (depend dep (path "../provider")))' >consumer/lib.dx
printf '%s\n' '(library "numbers" (expose api))' >provider/lib.dx
printf '%s\n' '(import dep/api)' '(fn f [] i32/T (api/answer))' >consumer/main.dx
printf 'check\ntype 2 17\ndefinition 2 17\n' >valid.requests
cat >valid.expected <<EOF
{"ok":true}
{"ok":true,"type":"(-> i32/T)"}
{"ok":true,"definition":"$work/provider/api.dx:1:5"}
EOF
printf 'check\n' >broken.requests
printf '{"ok":false,"diagnostic":"%s/consumer/main.dx:2:16: function result expects i32/T, got bool/T"}\n' "$work" >broken.expected
printf '%s\n' 'check-source "(fn g [] i32/T 5)" type 1 5' >overlay.requests
printf '%s\n' '{"ok":true,"type":"(-> i32/T)"}' >overlay.expected
change() {
  printf '(fn answer [] %s)\n' "$1" >provider/api.dx
  touch -d @1 provider/api.dx
}
exercise() {
  change 'i32/T 42'
  start_session "$query_dx" check "$@" --workspace . --stdio consumer/main.dx
  check_replies valid
  change 'bool/T true'
  check_replies broken
  check_replies overlay
  check_replies broken
  change 'i32/T 42'
  check_replies valid
  stop_session
  [[ ! -e node-called && ! -e lib/session-line.wasm ]]
}
exercise
exercise --compiler "$compiler"

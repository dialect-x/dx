#!/usr/bin/env bash
# Rechecks a library and its source positions across edits without a native host.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" || exit 0
source "$repo/tests/commands/query-fixture.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
# One checker worker must serve the fixed entry and every named buffer.
{
  printf '%s\n' '#!/usr/bin/env bash' 'case " $* " in *" session inspect "*) echo worker >> workers ;; esac'
  printf 'exec %q "$@"\n' "$(type -P wasmtime)"
} >bin/wasmtime
chmod +x bin/wasmtime
export PATH="$work/bin:$PATH"
mkdir consumer provider
printf '%s\n' '(library "app" (depend dep (path "../provider")))' >consumer/lib.dx
printf '%s\n' '(library "numbers" (expose api))' >provider/lib.dx
printf '%s\n' '(import dep/api)' '(fn f [] i32/T (api/answer))' >consumer/main.dx
printf 'check\ntype 2 17\ndefinition 2 17\n' >valid.requests
cat >valid.expected <<EOF
{"ok":true}
{"ok":true,"type":"(-> i32/T)"}
{"ok":true,"definition":"$work/provider/api.dx:1:12"}
EOF
printf 'check\n' >broken.requests
printf '{"ok":false,"diagnostic":"%s/consumer/main.dx:2:16: function result expects i32/T, got bool/T"}\n' "$work" >broken.expected
printf '%s\n' 'check-source "(fn g [] i32/T 5)" type 1 5' >overlay.requests
printf '%s\n' '{"ok":true,"type":"(-> i32/T)"}' >overlay.expected
cat >draft.requests <<'REQUESTS'
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)"
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)" type 2 17
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)" patch (replace (atom f) value)
check-import "provider/not-there.dx" "("
check-import "consumer/main.dx" ""
check-import "../provider/api.dx" ""
REQUESTS
cat >draft.expected <<'EXPECTED'
{"ok":true}
{"ok":true,"type":"(-> i32/T)"}
{"ok":true,"source":"(import dep/api)\n(fn value [] i32/T (api/answer))\n"}
{"ok":false,"diagnostic":"provider/not-there.dx: not an editable import of consumer/main.dx"}
{"ok":false,"diagnostic":"consumer/main.dx: expected a relative .dx import distinct from the entry"}
{"ok":false,"diagnostic":"expected a relative .dx import path"}
EXPECTED
printf '%s\n' 'check-import "provider/api.dx" "(import tax)\n(export/fn answer [] i32/T (+ 40 (tax/discount)))" definition 2 17' >tax.requests
cp tax.requests tax-broken.requests
cat >tax.expected <<EOF
{"ok":true,"definition":"$work/provider/api.dx:2:12"}
EOF
cat >tax-broken.expected <<EOF
{"ok":false,"diagnostic":"$work/provider/api.dx:2:34: argument 2 of '+' expects i32/T, got bool/T"}
EOF
# The same bytes in two different dependencies must produce different replies.
printf '%s\n' '(import dep/api)' '(import backup)' '(fn f [(x i32/T)] i32/T (+ x (api/answer)))' \
  '(fn g [] bool/T (backup/answer))' >consumer/client.dx
printf '%s\n' '(export/fn answer [] bool/T true)' >consumer/backup.dx
cat >switch.requests <<'REQUESTS'
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)"
check-import "consumer/backup.dx" "(export/fn answer [] i32/T 42)"
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)"
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)" rename 3 9 amount
check-import "provider/api.dx" "(export/fn answer [] i32/T 42)" patch (remove (form import dep/api)) (replace (exact (api/answer)) 1)
check-import "provider/api.dx" "bad json
check
REQUESTS
cat >switch.expected <<EOF
{"ok":true}
{"ok":false,"diagnostic":"$work/consumer/client.dx:4:17: function result expects bool/T, got i32/T"}
{"ok":true}
{"ok":true,"source":"(import dep/api)\n(import backup)\n(fn f [(amount i32/T)] i32/T (+ amount (api/answer)))\n(fn g [] bool/T (backup/answer))\n"}
{"ok":true,"source":"\n(import backup)\n(fn f [(x i32/T)] i32/T (+ x 1))\n(fn g [] bool/T (backup/answer))\n"}
{"ok":false,"diagnostic":"expected a JSON string containing the import source"}
{"ok":true}
EOF
# The same alias and entry text resolve differently in two sibling libraries.
mkdir peer flags loose
printf '%s\n' '(library "peer" (depend dep (path "../flags")))' >peer/lib.dx
printf '%s\n' '(library "flags" (expose api))' >flags/lib.dx
printf '%s\n' '(export/fn answer [] bool/T true)' >flags/api.dx
cat >entries.requests <<'REQUESTS'
check-entry "consumer/main.dx" "(import dep/api)\n(fn f [] i32/T (api/answer))"
check-entry "peer/new.dx" "(import dep/api)\n(fn f [] bool/T (api/answer))"
check-entry "peer/new.dx" "(import dep/api)\n(fn f [] i32/T (api/answer))"
check-entry "consumer/main.dx" "(import dep/api)\n(fn f [] i32/T (api/answer))"
check-entry "peer/lib.dx" "(library \"draft\")"
check-entry "peer/new.dx" "(library \"draft\")"
check-entry "peer/new.dx" "(import dep/api)\n(fn f [] bool/T (api/answer))"
check-entry "../outside.dx" ""
check-entry "loose/file.dx" "(import missing)"
check-entry "peer/new.dx" ""
check-entry "peer/new.dx" "unfinished
check
REQUESTS
cat >entries.expected <<EOF
{"ok":true}
{"ok":true}
{"ok":false,"diagnostic":"$work/peer/new.dx:2:16: function result expects i32/T, got bool/T"}
{"ok":true}
{"ok":true}
{"ok":false,"diagnostic":"$work/peer/new.dx:1:2: unbound name 'library'"}
{"ok":true}
{"ok":false,"diagnostic":"expected a relative .dx entry path"}
{"ok":false,"diagnostic":"$work/loose/file.dx:1:1: missing.dx: not found"}
{"ok":false,"diagnostic":"<stdin>: empty source stream"}
{"ok":false,"diagnostic":"expected a JSON string containing the entry source"}
{"ok":true}
EOF
change_tax() {
  printf '(export/fn discount [] %-11s)\n' "$1" >provider/tax.dx
  touch -d @1 provider/tax.dx
}
change() {
  printf '(export/fn answer [] %s)\n' "$1" >provider/api.dx
  touch -d @1 provider/api.dx
}
exercise() {
  : >workers
  change 'i32/T 42'
  start_session "$query_dx" check "$@" --workspace . --stdio consumer/main.dx
  check_replies valid
  check_replies entries
  [[ ! -e peer/new.dx ]] || false
  change 'bool/T true'
  check_replies broken
  check_replies draft
  change_tax 'i32/T 2'
  check_replies tax
  change_tax 'bool/T true'
  check_replies tax-broken
  change_tax 'i32/T 2'
  check_replies tax
  check_replies overlay
  check_replies broken
  change 'i32/T 42'
  check_replies valid
  stop_session
  printf 'worker\n' | cmp - workers
  start_session "$query_dx" check "$@" --workspace . --stdio consumer/client.dx
  check_replies switch
  stop_session
  [[ ! -e node-called && ! -e lib/session-line.wasm ]] || false
}
exercise
exercise --compiler "$compiler"

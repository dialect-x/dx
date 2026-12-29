#!/usr/bin/env bash
# Checks individual replies across live edits in a portable checkout test session.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" || verified_test_checkout || exit 0
source "$repo/tests/commands/query-fixture.sh"
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
# Count compiler sessions separately from the short-lived wrapper and test processes.
{
  cat <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *" session -- tests "*) echo worker >> workers ;;
  *" build-inputs "*)
    heap=default
    for arg; do
      case $arg in
        gc-heap-initial-size=*) heap=$arg ;;
        session-line.dx|test-wrapper.dx) echo "$heap" >"$arg.heap" ;;
      esac
    done ;;
esac
EOF
  printf 'exec %q "$@"\n' "$(type -P wasmtime)"
} >bin/wasmtime
chmod +x bin/wasmtime
export PATH="$work/bin:$PATH"
mkdir consumer provider
printf '%s\n' '(library "app" (depend dep (path "../provider")))' >consumer/lib.dx
printf '%s\n' '(library "numbers" (expose api))' >provider/lib.dx
printf '%s\n' '(import dep/api) (test "dependency" (= (compile (api/answer)) 42))' >consumer/use.test.dx
change() {
  printf '(export/fn answer [] i32/T %s)\n' "$1" >provider/api.dx
  touch -t 200001010000 provider/api.dx
}
printf 'list\ntest\ntest\n' >initial.requests
printf 'invalid\nresults\ntest\n' >changed.requests
printf 'test\n' >restored.requests
cat >initial.expected <<'EOF'
{"status":0,"stdout":"consumer/use.test.dx:1:37 dependency\n","stderr":""}
{"status":0,"stdout":"ok consumer/use.test.dx · dependency\n1 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":0,"stdout":"ok consumer/use.test.dx · dependency\n1 passed, 0 failed, 0 file errors\n","stderr":""}
EOF
cat >changed.expected <<'EOF'
{"status":2,"stdout":"","stderr":"expected test, list, results, test-import, list-import or results-import\n"}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"consumer/use.test.dx:1:37: FAIL dependency (returned false)\n  (= (compile (api/answer)) 42)\n  expected: 42\n    actual: 43\n","outcome":"failed","results":[{"label":"dependency","line":1,"column":37,"outcome":"false"}]}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"consumer/use.test.dx:1:37: FAIL dependency (returned false)\n  (= (compile (api/answer)) 42)\n  expected: 42\n    actual: 43\n"}
EOF
tail -1 initial.expected >restored.expected
cat >draft.requests <<'REQUESTS'
results-import "provider/api.dx" "(export/fn answer [] i32/T 43)"
test-import "provider/api.dx" "(export/fn answer [] i32/T 43)"
test-import "provider/api.dx" "(export/fn answer [] i32/T 43)"
list-import "provider/api.dx" "(export/fn answer [] i32/T 43)"
test-import "provider/api.dx" "; escaped \\ and \"quoted\"\n(export/fn answer [] i32/T 42)"
test
REQUESTS
{
  sed -n '2p' changed.expected
  tail -1 changed.expected
  tail -1 changed.expected
  head -1 initial.expected
  cat restored.expected restored.expected
} >draft.expected
exercise() {
  : >workers
  change 42
  start_session "$query_dx" test "$@" --workspace . --stdio consumer/use.test.dx
  # The first reply can include a compiler rebuild and cold Wasmtime compilation.
  check_replies draft 60
  check_replies initial
  change 43
  check_replies changed
  change 42
  check_replies restored
  stop_session
  printf 'worker\n' | cmp - workers
  [[ ! -e node-called && ! -e lib/session-line.wasm && ! -e lib/test-wrapper.wasm ]] || exit 1
}
exercise
# An explicit resident worker does not need the one-shot reporter source.
mv compiler/test-output.dx reporter.dx
exercise --compiler "$compiler"

# An inherited descriptor must not force a rebuild of the same session reader.
if [[ $OSTYPE == linux* && $BASH_VERSINFO -ge 5 ]]; then
  key=$(printf '%s' "$work/tools/session-line.dx" | sha256sum)
  record=$DX_CACHE_DIR/dx-run-v1/${key%% *}.inputs
  ln "$record" reader.inputs
  exercise --compiler "$compiler" 10</dev/null
  [[ reader.inputs -ef $record ]] || { echo 'Rebuilt the same session reader' >&2; exit 1; }

  # Let another compiler publish its reader between this build and its verification.
  cp "$compiler" other.wasm
  printf '\000\002\001v' >>other.wasm
  {
    echo '#!/usr/bin/env bash'
    printf 'move=%q record=%q root=%q\n' "$(type -P mv)" "$record" "$work"
    cat <<'EOF'
set -eu
"$move" "$@"
if [[ ${!#} == "$record" ]]; then
  rm "$root/bin/mv"
  cd "$root"
  printf 'check\n' | ./dx check --compiler lib/dx.wasm --workspace . --stdio consumer/use.test.dx >reopened
fi
EOF
  } >bin/mv
  chmod +x bin/mv
  exercise --compiler "$work/other.wasm"
  # A new compiler should need only one Wasmtime compilation for both helpers.
  cmp session-line.dx.heap test-wrapper.dx.heap
  printf '{"ok":true}\n' | cmp - reopened
  cmp reader.inputs "$record"
fi

# A checkout host left over from an older protocol must not consume the first request.
if "$verified"; then
  printf '%s\n' '#!/bin/sh' 'touch old-host-called' 'exit 97' >lib/test-host
  chmod +x lib/test-host
  printf '%s\n' stale >lib/test-host.inputs
  printf '%s\n' unused >lib/test-output.wasm
  exercise --compiler "$compiler"
  [[ ! -e old-host-called && ! -e node-called ]] || exit 1
  grep -Fxq stale lib/test-host.inputs
fi

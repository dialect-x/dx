#!/usr/bin/env bash
# Exercises the installed checker, builder and test runner across live edits and changes to their directory grants.
set -euCo pipefail
unset CDPATH DX_COMPILER
root=$(cd -- "$1" && pwd -P)
[[ ! -e $root/lib/build-host ]] || exit 1
source "$(dirname -- "$0")/../tools/scratch.sh"
work=$(scratch_directory portable-check)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir bin project dependency
printf '%s\n' '#!/bin/sh' 'echo unexpected-node >&2' 'exit 42' > bin/node
chmod +x bin/node
export PATH="$work/bin:$PATH" DX_CACHE_DIR=$work/cache
printf '%s\n' '(fn f [] i32/T 42)' > project/main.dx
printf '%s\n' '(library "numbers" (expose api))' > dependency/lib.dx
printf '%s\n' '(export/fn value [] i32/T 42)' > dependency/api.dx
cp "$root/lib/dx.wasm" pinned.wasm
# On macOS a caller under /var can refer to the same workspace through /private/var.
# Test both relative and absolute names while preserving the workspace boundary.
mkdir physical
ln -s physical "linked project"
ln -s ../physical project/redirect
ln -s "$root" "linked tools"
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println 42))' > physical/answer.dx
printf '%s\n' '(test "answer" (= 42 42))' > physical/answer.test.dx
cd "linked project"
launcher="$work/linked tools/dx"
[[ $("$launcher" run answer.dx) == 42 ]] || exit 1
"$launcher" check --workspace . "$PWD/answer.dx"
"$launcher" build --compiler "$work/pinned.wasm" "$PWD/answer.dx" -o answer.wasm
[[ $(wasmtime answer.wasm) == 42 ]] || exit 1
"$launcher" test | grep -F '1 passed, 0 failed' >/dev/null
printf '%s\n' '(fn main [] unit/T 42)' > invalid.dx
if "$launcher" check invalid.dx > out 2> err; then exit 1; fi
grep -Fxq "$(pwd -P)/invalid.dx:1:20: function result expects unit/T, got i32/T" err
if "$launcher" check --workspace "$work/project" "$work/project/redirect/answer.dx" >| out 2>| err; then exit 1; fi
grep -Fxq 'Expected an entry inside the granted workspace' err
cd "$work"
start_session() {
  session=$1
  mkfifo requests replies
  "$root/dx" "$@" < requests > replies 2>| errors &
  pid=$!
  exec 3>requests 4<replies
  rm requests replies
}
finish_session() {
  if IFS= read -r extra <&4; then echo "Unexpected reply $extra" >&2; exit 1; fi
  wait "$pid"
  [[ ! -s errors ]] || { cat errors >&2; exit 1; }
  exec 4<&-
}
reply() {
  local actual
  IFS= read -r -t 15 actual <&4 || {
    printf 'Missing reply from %s for %q\n' "$session" "$1" >&2
    cat errors >&2
    exit 1
  }
  [[ $actual == "$1"* ]] || { printf 'Expected %s but received %s\n' "$1" "$actual" >&2; exit 1; }
}
ok='{"ok":true}'
bad='{"ok":false,"diagnostic":'
start_session eval --stdio
# Respond to CR immediately and keep embedded NUL distinct from the following digit.
printf '21\r' >&3
reply '{"ok":true,"type":"i32/T","value":"21"}'
printf '\n4\0002\r\n"\\n"\n42' >&3
exec 3>&-
reply "$bad\"<eval>:1:1: unbound name '4\\u00002'\"}"
reply '{"ok":true,"type":"text/T","value":"\"\\n\""}'
reply '{"ok":true,"type":"i32/T","value":"42"}'
finish_session

start_session check --compiler "$work/pinned.wasm" --workspace . --stdio project/main.dx
# CR must deliver the first request before the optional LF arrives.
printf 'check\r' >&3
reply "$ok"
# A later grant change must restart with the originally selected image.
printf 'invalid' >| pinned.wasm
printf '\ncheck\0007\ncheck-source "(fn f [] i32/T true)"\rcheck\n' >&3
reply "$bad"
reply "$bad\"$work/project/main.dx:1:16:"
reply "$ok"
printf 'check-source "%131072s(fn f [] i32/T 42)" type 1 131077\n' '' >&3
reply '{"ok":true,"type":"(-> i32/T)"}'
printf '%s\n' 'check-source "(fn f [] i32/T 42)" definition 1 5' >&3
reply "{\"ok\":true,\"definition\":\"$work/project/main.dx:1:5\"}"
# Only a session with the workspace grant can check the sibling library.
printf '%s\n' 'check-entry "dependency/buffer.dx" "(fn f [] i32/T 1)"' >&3
reply "$bad\"dependency/buffer.dx: expected an entry directory inside the session root\"}"
# The wider workspace becomes an import root only while the manifest is present.
printf '%s\n' '(import dep/api)' '(fn f [] i32/T (api/value))' >| project/main.dx
printf 'check\n' >&3
reply "$bad"
printf '%s\n' '(library "app" (depend dep (path "../dependency")))' > project/lib.dx
printf 'check\n' >&3
reply "$ok"
printf '%s\n' 'check-entry "dependency/buffer.dx" "(fn f [] i32/T 1)"' \
  'check-entry "project/new.dx" "(import dep/api)\n(fn f [] bool/T (api/value))"' \
  'check-entry "dependency/buffer.dx" "(fn f [] i32/T true)"' 'check' >&3
reply "$ok"
reply "$bad\"$work/project/new.dx:2:17: function result expects bool/T, got i32/T\"}"
reply "$bad\"$work/dependency/buffer.dx:1:16: function result expects i32/T, got bool/T\"}"
reply "$ok"
[[ ! -e dependency/buffer.dx && ! -e project/new.dx ]] || exit 1
rm project/lib.dx
printf 'check\n' >&3
reply "$bad"
printf '%s\n' 'check-entry "dependency/buffer.dx" "(fn f [] i32/T 1)"' >&3
reply "$bad\"dependency/buffer.dx: expected an entry directory inside the session root\"}"
# The old directory descriptor still names the broken source.
mv project previous
mkdir project
printf '%s\n' '(fn f [] bool/T true)' > project/main.dx
printf 'type 1 5\rcheck' >&3
exec 3>&-
reply '{"ok":true,"type":"(-> bool/T)"}'
reply "$ok"
finish_session

# Send adjacent binary payloads in one write so a buffered reader cannot hide a lost suffix.
source "$root/tools/publish-module.sh"
printf 'a\0b\0asm\n' | {
  read_publication 3 4 paths magic
  IFS= read -r end && [[ -z $end ]] || exit 1
}
printf 'a\0b' | cmp - paths
printf '\0asm' | cmp - magic

# Reject EOF in either payload and preserve the next byte after a multi-chunk module.
if printf 'ab' | read_publication 3 4 paths magic; then exit 1; fi
if printf 'abc123' | read_publication 3 4 paths magic; then exit 1; fi
printf '%65537s' '' > large
{ printf 'abc'; cat large; printf 'next\n'; } | {
  read_publication 3 65537 paths magic
  IFS= read -r end && [[ $end == next ]] || exit 1
}
cmp large magic

# Recheck output aliases after a successful publication in the same session.
printf '%s\n' '(import leaf)' '(export/fn f [] i32/T (leaf/value))' >| project/main.dx
printf '%s\n' '(export/fn value [] i32/T (compile (* 6 7)))' > project/leaf.dx
cp project/leaf.dx saved.dx
start_session build --module --stdio project/main.dx -o result.wasm
printf 'build\n' >&3
reply "$ok"
mv result.wasm saved.wasm
draft='build-import "leaf.dx" "(export/fn value [] i32/T (compile (+ 40 3)))"'
printf '%s\n' "$draft" >&3
reply "$ok"
wasmtime run --invoke f result.wasm >draft.value 2>draft.error
printf '43\n' | cmp - draft.value
printf 'build\n' >&3
reply "$ok"
cmp saved.wasm result.wasm
rm result.wasm
ln project/leaf.dx result.wasm
printf '%s\n' "$draft" build >&3
reply "$bad"
reply "$bad"
[[ project/leaf.dx -ef result.wasm ]] || exit 1
cmp saved.dx project/leaf.dx
rm result.wasm
cp saved.wasm result.wasm
chmod 640 result.wasm
printf '%s\n' '(export/fn value [] i32/T (compile (i32/div 1 0)))' >| project/leaf.dx
printf 'build\n' >&3
reply "$bad"
cmp saved.wasm result.wasm
cp saved.dx project/leaf.dx
printf 'build\n' >&3
exec 3>&-
reply "$ok"
finish_session
cmp saved.wasm result.wasm
if [[ $OSTYPE == darwin* ]]; then permissions=$(stat -f %Lp result.wasm)
else permissions=$(stat -c %a result.wasm)
fi
[[ $permissions == 640 ]] || exit 1

# Verify reuse independently of the responses and keep the compiler pinned through edits.
engine=$(type -P wasmtime)
{
  echo '#!/usr/bin/env bash'
  cat <<'SH'
case " $* " in
  *" session inspect "*|*" session publish "*|*" session -- tests "*)
    if [[ -f slow-close ]]; then
      IFS= read -r request || exit 1
      printf '%s\n' '{"ok":true}'
      # A worker may finish cleanup after closing stdout or stall with either pipe state.
      case $(<slow-close) in
        clean)
          if IFS= read -r request; then exit 1; fi
          exec 1>&-
          sleep 0.05
          rm slow-close
          exit 0 ;;
        early) exec 1>&- ;;
      esac
      # Bound the negative control even when testing a launcher with no retirement deadline.
      exec perl -e 'sleep 6; unlink "slow-close"; exit 1'
    fi
    if [[ -f stop-worker ]]; then
      # Close the request pipe before acknowledging the first request.
      IFS= read -r request || exit 1
      exec 0<&-
      first=$(<stop-worker)
      rm stop-worker && printf '%s\n' "$first"
      exit 1
    fi ;;
esac
case " $* " in *" session -- tests "*) echo worker >> workers ;; esac
SH
  printf 'exec %q "$@"\n' "$engine"
} > bin/wasmtime
chmod +x bin/wasmtime
printf '%s\n' '(import leaf)' '(test "answer" [seed] (= (leaf/value) 42))' '(test "hidden" true)' > project/live.test.dx
cp "$root/lib/dx.wasm" selected.wasm
start_session test --compiler "$work/selected.wasm" --filter answer --seed 3 --cases 2 --stdio project/live.test.dx
listed='{"status":0,"stdout":"project/live.test.dx:2:23 answer\n","stderr":""}'
passed='{"status":0,"stdout":"ok project/live.test.dx · answer (2 cases)\n1 passed, 0 failed, 0 file errors\n","stderr":""}'
printf 'list\r' >&3
reply "$listed"
printf 'invalid' >| selected.wasm
printf '\ntest\nresults\ntest\ntest\0007\n' >&3
reply "$passed"
reply '{"status":0,"stdout":"ok project/live.test.dx · answer (2 cases)\n1 passed, 0 failed, 0 file errors\n","stderr":"","outcome":"passed","results":[{"label":"answer","line":2,"column":23,"outcome":"pass","cases":2}]}'
reply "$passed"
reply '{"status":2,"stdout":"","stderr":"expected test, list, results, test-import, list-import or results-import\n"}'
printf '%s\n' 'test-import "leaf.dx" "(export/fn value [] i32/T 43)"' 'list-import "leaf.dx" "(export/fn value [] i32/T 43)"' \
  'results-import "leaf.dx" "(export/fn value [] i32/T 43)"' test >&3
reply '{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"project/live.test.dx:2:23: FAIL answer'
reply "$listed"
reply '{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"project/live.test.dx:2:23: FAIL answer (returned false)\n  (= (leaf/value) 42)\n  expected: 42\n    actual: 43\n  case 1 of 2, replay with --seed 3 --cases 1\n","outcome":"failed","results":[{"label":"answer","line":2,"column":23,"outcome":"false","cases":1,"seed":3}]}'
reply "$passed"
printf '%s\n' '(export/fn value [] i32/T true)' >| project/leaf.dx
printf 'test\n' >&3
reply '{"status":1,"stdout":"","stderr":"project/live.test.dx:'
printf '%s\n' '(export/fn value [] i32/T 43)' >| project/leaf.dx
printf 'test\n' >&3
reply '{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"project/live.test.dx:2:23: FAIL answer'
printf '%s\n' '(import/fn pulse "demo" "pulse" [] i32/T)' '(export/fn value [] i32/T (pulse))' >| project/leaf.dx
printf 'test\ntest\nlist\n' >&3
missing='{"status":1,"stdout":"","stderr":"project/live.test.dx: Missing test host function \"demo\" \"pulse\"\n"}'
reply "$missing"
reply "$missing"
reply "$listed"
cp saved.dx project/leaf.dx
printf 'list\ntest' >&3
exec 3>&-
reply "$listed"
reply "$passed"
finish_session
[[ $(<workers) == worker ]] || exit 1

# The failed second write must produce one JSON reply and a fresh worker must answer the third.
check_restart() {
  local request=$1 first=$2 failed=$3 resumed=$4
  shift 4
  printf '%s\n' "$first" > stop-worker
  start_session "$@"
  printf '%s\n' "$request" "$request" "$request" >&3
  exec 3>&-
  reply "$first"
  reply "$failed"
  reply "$resumed"
  finish_session
}
stopping='{"ok":false,"diagnostic":"stopping"}'
check_restart check "$stopping" '{"ok":false,"diagnostic":"Check worker failed"}' "$ok" \
  check --stdio project/main.dx
if [[ $OSTYPE == darwin* ]]; then
  for shutdown in clean open early; do
    echo "$shutdown" > slow-close
    start_session check --stdio project/main.dx
    printf 'check\n' >&3
    exec 3>&-
    reply "$ok"
    finish_session
    if [[ $shutdown == clean ]]; then
      [[ ! -e slow-close ]] || { echo 'Worker did not finish cleanup' >&2; exit 1; }
    else
      [[ -f slow-close ]] || { echo "Worker was not retired after the last reply ($shutdown)" >&2; exit 1; }
      rm slow-close
    fi
  done
fi
check_restart build "$stopping" '{"ok":false,"diagnostic":"Build worker failed"}' "$ok" \
  build --module --stdio project/main.dx -o resumed.wasm
cmp saved.wasm resumed.wasm
check_restart list '{"status":1,"stdout":"","stderr":"stopping\n"}' \
  '{"status":1,"stdout":"","stderr":"Test worker failed\n"}' "$listed" \
  test --filter answer --stdio project/live.test.dx

# An older worker can start sending the saved test table in response to a draft.
printf '%s\n' 'DXTEST1 0' > stop-worker
start_session test --filter answer --stdio project/live.test.dx
printf '%s\n' 'test-import "leaf.dx" "(export/fn value [] i32/T 43)"' list >&3
exec 3>&-
reply '{"status":1,"stdout":"","stderr":"Test worker did not acknowledge the draft.\n"}'
reply "$listed"
finish_session

# The same older response must leave the worker ready to restart for a new request.
printf '%s\n' 'DXTEST1 0' > stop-worker
start_session test --filter answer --stdio project/live.test.dx
printf 'results\nlist\n' >&3
exec 3>&-
reply '{"status":1,"stdout":"","stderr":"Test worker did not acknowledge the results request.\n"}'
reply "$listed"
finish_session

# Confirming a draft alone cannot promise a detailed report.
printf '%s\n' 'DXDRAFT1' > stop-worker
start_session test --filter answer --stdio project/live.test.dx
printf '%s\n' 'results-import "leaf.dx" "(export/fn value [] i32/T 43)"' list >&3
exec 3>&-
reply '{"status":1,"stdout":"","stderr":"Test worker did not acknowledge the results request.\n"}'
reply "$listed"
finish_session

# Only a library may resolve a sibling dependency through the workspace.
printf '%s\n' '(import dep/api)' '(test "dependency" (= (compile (api/value)) 42))' > project/library.test.dx
printf '%s\n' '(library "app" (depend dep (path "../dependency")))' > project/lib.dx
start_session test --workspace . --stdio project/library.test.dx
printf 'test\n' >&3
reply '{"status":0,"stdout":"ok project/library.test.dx · dependency\n1 passed, 0 failed, 0 file errors\n","stderr":""}'
rm project/lib.dx
printf 'test\n' >&3
exec 3>&-
reply '{"status":1,"stdout":"","stderr":"project/library.test.dx:'
finish_session

#!/usr/bin/env bash
# Checks resident test usage and the exact reply for a multiline filter.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx test session.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$work/cache"
mkdir -p .input/app .input/provider
printf '%s' '(library "numbers" (expose math))' >.input/provider/lib.dx
printf '%s' '(fn two [] i32/T 2)' >.input/provider/math.dx
printf '%s' '(library "app" (depend n (path "../provider")))' >.input/app/lib.dx
printf '%s' '(fn three [] i32/T 3)' >.input/app/local.dx
file=.input/app/probe.test.dx
printf '%s' '(test "saved" true)' >"$file"
usage() {
  local status=0
  "$repo/dx" test --stdio "$@" </dev/null >|out 2>|err || status=$?
  [[ $status == 2 && ! -s out ]]
  grep -q '^Usage: dx test ' err
}
usage
usage -
usage --list "$file"
usage "$file" "$file"
usage --stdin-file "$file"

# Nested compile-time requests must finish before the selected case runs.
label=$'two "λ" \\ \nlist'
printf '%s' '(import std/cli)
(test "two \"λ\" \\ \nlist" (= (compile (+ (compile 40) 2)) 42))
(test "other" (do (cli/exit 7) false))' >|"$file"
printf 'test\n' | "$repo/dx" test --workspace .input --stdio --filter "$label" "$file" >|out 2>|err
[[ ! -s err ]]
printf '%s\n' '{"status":0,"stdout":"ok .input/app/probe.test.dx · two \"λ\" \\ \nlist\n1 passed, 0 failed, 0 file errors\n","stderr":""}' | cmp - out

# Start on a draft and verify the saved module after changing and listing drafts.
printf '%s\n' '(import n/math)' '(test "sum" (= (math/two) 2))' '(test "hidden" false)' >|"$file"
# A saved record may exist before a new session executes its first draft.
printf 'test\n' | "$repo/dx" test --workspace .input --stdio --filter sum "$file" >saved 2>|err
[[ ! -s err ]] || { cat err >&2; exit 1; }
printf '%s\n' '{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}' | cmp - saved
cat >requests <<'REQUESTS'
test-import "provider/math.dx" "(fn two [] i32/T 3)"
test
list-import "provider/math.dx" "(fn two [] i32/T true)"
list
test-import "provider/math.dx" "(fn two [] i32/T 4)"
test-import "provider/math.dx" "(fn two [] i32/T 4)"
test-import "app/local.dx" "("
test-import "provider/math.dx" "(fn two [] i32/T 2)" test
list-import "provider/math.dx" "(fn two [] i32/T 2)"
test
REQUESTS
printf 'test-import "provider/math.dx" "(fn two [] i32/T 3)"\0007\n' >>requests
printf 'test-import "provider/math.dx" "%131072s(fn two [] i32/T 2)"\r\ntest' '' >>requests
"$repo/dx" test --workspace .input --stdio --filter sum "$file" <requests >|out 2>|err
[[ ! -s err ]] || { cat err >&2; exit 1; }
cmp - out <<'REPLIES'
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 3\n"}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: provider/math.dx:1:18: function result expects i32/T, got bool/T\n"}
{"status":0,"stdout":".input/app/probe.test.dx:2:13 sum\n","stderr":""}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 4\n"}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 4\n"}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: app/local.dx: not an editable import of app/probe.test.dx\n"}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: unexpected text after the import source\n"}
{"status":0,"stdout":".input/app/probe.test.dx:2:13 sum\n","stderr":""}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: expected a space after the import source\n"}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}
REPLIES
printf '%s' '(fn two [] i32/T 2)' | cmp - .input/provider/math.dx

# A library module can test a draft dependency and then return to the saved one.
printf '%s\n' '(import n/math)' '(fn select [] i32/T 0)' '(test "two" (= (math/two) 2))' >.input/app/items.dx
printf '%s\n' list 'test-import "provider/math.dx" "(fn two [] i32/T 4)"' test |
  "$repo/dx" test --workspace .input --as-module --stdio .input/app/items.dx >module-replies
cmp - module-replies <<'REPLIES'
{"status":0,"stdout":".input/app/items.dx:3:13 two\n","stderr":""}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/items.dx:3:13: FAIL two (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 4\n"}
{"status":0,"stdout":"ok .input/app/items.dx · two\n1 passed, 0 failed, 0 file errors\n","stderr":""}
REPLIES

# An unknown request must not execute the saved tests.
printf 'future-mode\nlist\n' | wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
  --dir ".input::." --dir "$repo/std::std" "$compiler" --std-preopen --entry app/probe.test.dx \
  --library session -- tests "$file" "sum" 0 100 >worker
cmp - worker <<'REPLIES'
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: unknown test session request\n"}
{"status":0,"stdout":".input/app/probe.test.dx:2:13 sum\n","stderr":""}
REPLIES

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
printf '%s' '(export/fn two [] i32/T 2)' >.input/provider/math.dx
printf '%s' '(library "app" (depend n (path "../provider")))' >.input/app/lib.dx
printf '%s' '(export/fn three [] i32/T 3)' >.input/app/local.dx
file=.input/app/probe.test.dx
printf '%s' '(test "saved" true)' >"$file"
usage() {
  local status=0
  "$repo/dx" test --stdio "$@" </dev/null >|out 2>|err || status=$?
  [[ $status == 2 && ! -s out ]] || false
  grep -q '^Usage: dx test ' err
}
usage
usage -
usage --list "$file"
usage "$file" "$file"
usage --stdin-file "$file"

# Only results adds ordered outcomes, even after a failed run in this session.
check_results() {
  local suite=$1 streams rows
  shift
  IFS= read -r streams
  IFS= read -r rows
  printf 'results\r\ntest\nresults' | "$repo/dx" test --stdio "$@" "$suite.test.dx" >|out 2>|err
  [[ ! -s err ]] || { cat err >&2; exit 1; }
  printf '{%s,%s}\n{%s}\n{%s,%s}\n' "$streams" "$rows" "$streams" "$streams" "$rows" | cmp - out
}
printf '%s\n' '(test "probe" false)' >negative.test.dx
printf '%s\n' '(test "probe" (trap))' >trap.test.dx
printf '%s\n' '(test "probe" missing)' >typo.test.dx
printf '%s\n' '(fn no-tests [] bool/T true)' >nothing.test.dx
printf '%s\n' '(test "probe" true)' >success.test.dx
check_results negative <<'JSON'
"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"negative.test.dx:1:15: FAIL probe (returned false)\n  false\n"
"outcome":"failed","results":[{"label":"probe","line":1,"column":15,"outcome":"false"}]
JSON
check_results trap <<'JSON'
"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"trap.test.dx:1:15: FAIL probe (unreachable)\n  (trap)\n"
"outcome":"failed","results":[{"label":"probe","line":1,"column":15,"outcome":"trap"}]
JSON
check_results typo <<'JSON'
"status":1,"stdout":"","stderr":"typo.test.dx:1:15: unbound name 'missing'\n"
"outcome":"compile-error","results":[]
JSON
check_results nothing <<'JSON'
"status":1,"stdout":"","stderr":"No tests found\n"
"outcome":"empty","results":[]
JSON
check_results success <<'JSON'
"status":0,"stdout":"ok success.test.dx · probe\n1 passed, 0 failed, 0 file errors\n","stderr":""
"outcome":"passed","results":[{"label":"probe","line":1,"column":15,"outcome":"pass"}]
JSON
check_results success --filter missing <<'JSON'
"status":1,"stdout":"","stderr":"No tests match \"missing\"\n"
"outcome":"empty","results":[]
JSON

# A misleading label or guest stream has no influence on the outcome or the next case.
cat >mixed.test.dx <<'DX'
(import std/cli)
(test "pass" true)
(test "bad" false)
(test "FAIL \"bad\"\n{\"outcome\":\"false\"}"
  (do (cli/println "FAIL bad (returned false)") (cli/eprintln "{\"results\":[{}]}") (trap)))
(test "last" true)
DX
check_results mixed <<'JSON'
"status":1,"stdout":"ok mixed.test.dx · pass\nFAIL bad (returned false)\nok mixed.test.dx · last\n2 passed, 2 failed, 0 file errors\n","stderr":"mixed.test.dx:3:13: FAIL bad (returned false)\n  false\n{\"results\":[{}]}\nmixed.test.dx:5:3: FAIL FAIL \"bad\"\n{\"outcome\":\"false\"} (unreachable)\n  (do (cli/println \"FAIL bad (returned false)\") (cli/eprintln \"{\\\"results\\\":[{}]}\") (trap))\n"
"outcome":"failed","results":[{"label":"pass","line":2,"column":14,"outcome":"pass"},{"label":"bad","line":3,"column":13,"outcome":"false"},{"label":"FAIL \"bad\"\n{\"outcome\":\"false\"}","line":5,"column":3,"outcome":"trap"},{"label":"last","line":6,"column":14,"outcome":"pass"}]
JSON

# Nested compile-time requests must finish before the selected case runs.
label=$'two "λ" \\ \nlist'
printf '%s' '(import std/cli)
(test "two \"λ\" \\ \nlist" (= (compile (+ (compile 40) 2)) 42))
(test "other" (do (cli/exit 7) false))' >|"$file"
printf 'test\n' | "$repo/dx" test --workspace .input --stdio --filter "$label" "$file" >|out 2>|err
[[ ! -s err ]] || false
printf '%s\n' '{"status":0,"stdout":"ok .input/app/probe.test.dx · two \"λ\" \\ \nlist\n1 passed, 0 failed, 0 file errors\n","stderr":""}' | cmp - out

# Start on a draft and verify the saved module after changing and listing drafts.
printf '%s\n' '(import n/math)' '(test "sum" (= (math/two) 2))' '(test "hidden" false)' >|"$file"
# A saved record may exist before a new session executes its first draft.
printf 'test\n' | "$repo/dx" test --workspace .input --stdio --filter sum "$file" >saved 2>|err
[[ ! -s err ]] || { cat err >&2; exit 1; }
printf '%s\n' '{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}' | cmp - saved
cat >requests <<'REQUESTS'
test-import "provider/math.dx" "(export/fn two [] i32/T 3)"
test
list-import "provider/math.dx" "(export/fn two [] i32/T true)"
list
test-import "provider/math.dx" "(export/fn two [] i32/T 4)"
test-import "provider/math.dx" "(export/fn two [] i32/T 4)"
test-import "app/local.dx" "("
test-import "provider/math.dx" "(export/fn two [] i32/T 2)" test
list-import "provider/math.dx" "(export/fn two [] i32/T 2)"
test
REQUESTS
printf 'test-import "provider/math.dx" "(export/fn two [] i32/T 3)"\0007\n' >>requests
printf 'test-import "provider/math.dx" "%131072s(export/fn two [] i32/T 2)"\r\ntest' '' >>requests
"$repo/dx" test --workspace .input --stdio --filter sum "$file" <requests >|out 2>|err
[[ ! -s err ]] || { cat err >&2; exit 1; }
cmp - out <<'REPLIES'
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 3\n"}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":""}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: provider/math.dx:1:25: function result expects i32/T, got bool/T\n"}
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
printf '%s' '(export/fn two [] i32/T 2)' | cmp - .input/provider/math.dx

# A detailed draft must never run the existing saved record or publish an edited one.
"$repo/dx" test --workspace .input --stdio --filter sum "$file" >details <<'REQUESTS'
results-import "provider/math.dx" "(export/fn two [] i32/T 3)"
results-import "provider/math.dx" "(export/fn two [] i32/T (trap))"
results-import "provider/math.dx" "(export/fn two [] i32/T true)"
results-import "provider/math.dx" "(export/fn two [] i32/T 2)" test
results-import "provider/math.dx" "(import/fn read \"foreign\" \"read\" [] i32/T) (export/fn two [] i32/T (read))"
results
REQUESTS
cmp - details <<'REPLIES'
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 3\n","outcome":"failed","results":[{"label":"sum","line":2,"column":13,"outcome":"false"}]}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/probe.test.dx:2:13: FAIL sum (unreachable)\n  (= (math/two) 2)\n","outcome":"failed","results":[{"label":"sum","line":2,"column":13,"outcome":"trap"}]}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: provider/math.dx:1:25: function result expects i32/T, got bool/T\n","outcome":"compile-error","results":[]}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: unexpected text after the import source\n","outcome":"compile-error","results":[]}
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: Missing test host function \"foreign\" \"read\"\n","outcome":"host-error","results":[]}
{"status":0,"stdout":"ok .input/app/probe.test.dx · sum\n1 passed, 0 failed, 0 file errors\n","stderr":"","outcome":"passed","results":[{"label":"sum","line":2,"column":13,"outcome":"pass"}]}
REPLIES
printf '%s' '(export/fn two [] i32/T 2)' | cmp - .input/provider/math.dx
printf 'test\n' | "$repo/dx" test --workspace .input --stdio --filter sum "$file" | cmp - saved

# A library module can test a draft dependency and then return to the saved one.
printf '%s\n' '(import n/math)' '(export/fn select [] i32/T 0)' '(test "two" (= (math/two) 2))' >.input/app/items.dx
printf '%s\n' list 'test-import "provider/math.dx" "(export/fn two [] i32/T 4)"' test |
  "$repo/dx" test --workspace .input --as-module --stdio .input/app/items.dx >module-replies
cmp - module-replies <<'REPLIES'
{"status":0,"stdout":".input/app/items.dx:3:13 two\n","stderr":""}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":".input/app/items.dx:3:13: FAIL two (returned false)\n  (= (math/two) 2)\n  expected: 2\n    actual: 4\n"}
{"status":0,"stdout":"ok .input/app/items.dx · two\n1 passed, 0 failed, 0 file errors\n","stderr":""}
REPLIES

# A filtered report can carry a separate literal pool only when the host requests one.
saved_value='(export/fn value [(x i32/T)] i32/T (+ x 1))'
printf '%s' "$saved_value" >left.dx
printf '%s' "$saved_value" >right.dx
"$repo/dx" run "$repo/tests/fixtures/test-session.dx" >large.test.dx
check_results large --filter focus <<'JSON'
"status":0,"stdout":"ok large.test.dx · focus\n1 passed, 0 failed, 0 file errors\n","stderr":""
"outcome":"passed","results":[{"label":"focus","line":3,"column":15,"outcome":"pass"}]
JSON
check_frame() {
  local request=$1 acknowledgement=$2 expected=$3 ack frame
  shift 3
  printf '%s\n' "$request" '[[false,0,"","","",""]]' |
    wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y "$@" \
      --dir . --dir "$repo/std::std" "$compiler" --std-preopen --entry large.test.dx \
      session -- tests large.test.dx focus 0 100 >|frames
  {
    IFS= read -r ack
    IFS= read -r frame
  } <frames
  [[ $ack == "$acknowledgement" ]] || { echo "Expected $acknowledgement, got $ack" >&2; exit 1; }
  [[ $frame =~ ^$expected' '[1-9][0-9]*$ ]] || { echo "Expected $expected, got $frame" >&2; exit 1; }
}
draft='"left.dx" "(export/fn value [(x i32/T)] i32/T (+ x 2))"'
for mode in 0 1; do
  expected=DXTEST1
  if [[ $mode == 1 ]]; then expected=DXPOOL1; fi
  check_frame results DXRESULTS1 "$expected" --env "DX_TEST_POOL=$mode"
  check_frame "results-import $draft" DXRESULTS1 "$expected" --env DX_TEST_POOL=1 --env "DX_TEST_IMPORT_POOL=$mode"
  check_frame "test-import $draft" DXDRAFT1 "$expected" --env DX_TEST_POOL=1 --env "DX_TEST_IMPORT_POOL=$mode"
done

# Edits affect only the named draft and each request starts from the saved files.
"$repo/dx" test --stdio --filter focus large.test.dx >edits <<'REQUESTS'
results-import "left.dx" "(export/fn value [(x i32/T)] i32/T (+ x 2))"
test-import "left.dx" "(export/fn value [(x i32/T)] i32/T (+ x 3))"
results-import "right.dx" "(export/fn value [(x i32/T)] i32/T (+ x 4))"
results-import "right.dx" "(export/fn value [(x i32/T)] i32/T (+ x 5))"
results
REQUESTS
cmp - edits <<'REPLIES'
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"large.test.dx:3:15: FAIL focus (returned false)\n  (= (left/value (offset)) (right/value 20))\n  expected: 21\n    actual: 22\n","outcome":"failed","results":[{"label":"focus","line":3,"column":15,"outcome":"false"}]}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"large.test.dx:3:15: FAIL focus (returned false)\n  (= (left/value (offset)) (right/value 20))\n  expected: 21\n    actual: 23\n"}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"large.test.dx:3:15: FAIL focus (returned false)\n  (= (left/value (offset)) (right/value 20))\n  expected: 24\n    actual: 21\n","outcome":"failed","results":[{"label":"focus","line":3,"column":15,"outcome":"false"}]}
{"status":1,"stdout":"0 passed, 1 failed, 0 file errors\n","stderr":"large.test.dx:3:15: FAIL focus (returned false)\n  (= (left/value (offset)) (right/value 20))\n  expected: 25\n    actual: 21\n","outcome":"failed","results":[{"label":"focus","line":3,"column":15,"outcome":"false"}]}
{"status":0,"stdout":"ok large.test.dx · focus\n1 passed, 0 failed, 0 file errors\n","stderr":"","outcome":"passed","results":[{"label":"focus","line":3,"column":15,"outcome":"pass"}]}
REPLIES
printf '%s' "$saved_value" | cmp - left.dx
printf '%s' "$saved_value" | cmp - right.dx

# An unknown request must not execute the saved tests.
printf 'future-mode\nlist\n' | wasmtime run -W gc=y,function-references=y,tail-call=y,exceptions=y \
  --dir ".input::." --dir "$repo/std::std" "$compiler" --std-preopen --entry app/probe.test.dx \
  --library session -- tests "$file" "sum" 0 100 >worker
cmp - worker <<'REPLIES'
{"status":1,"stdout":"","stderr":".input/app/probe.test.dx: unknown test session request\n"}
{"status":0,"stdout":".input/app/probe.test.dx:2:13 sum\n","stderr":""}
REPLIES

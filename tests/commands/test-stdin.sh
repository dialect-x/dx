#!/usr/bin/env bash
# Exercises unsaved anonymous test suites through the same pipes as an editor.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx stdin tests.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
export DX_COMPILER=$compiler

run() {
  local expected=$1 input=$2 status=0
  shift 2
  printf '%s' "$input" | "$repo/dx" test "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat out err >&2; exit 1; fi
  if (( !status )); then [[ ! -s err ]]; fi
}

source='(test "skip" false)
(test "probe" [seed] (= seed -2))'
run 0 "$source" --filter probe --seed -2 --cases 1 -
printf 'ok <stdin> · probe (1 case)\n1 passed, 0 failed, 0 file errors\n' | cmp - out
run 0 "$source" --list -
printf '<stdin>:1:14 skip\n<stdin>:2:22 probe\n' | cmp - out
run 1 "$source" --filter probe -
printf '0 passed, 1 failed, 0 file errors\n' | cmp - out
printf '%s\n' '<stdin>:2:22: FAIL probe (returned false)' '  (= seed -2)' \
  '  expected: -2' '    actual: 0' '  case 1 of 100, replay with --seed 0 --cases 1' | cmp - err
run 1 $'\xff' -
[[ ! -s out ]] || false
printf '<stdin>: invalid UTF-8\n' | cmp - err

# Anonymous source includes the marked tests in the same order as a saved module.
examples='; @module
; @example
; ```dx
; (test "example" (= (value) 42))
; ```

(fn value [] i32/T 43)
(test "ordinary" true)'
run 0 "$examples" --list -
printf '%s\n' '<stdin>:4:19 example' '<stdin>:8:18 ordinary' | cmp - out
run 1 "$examples" -
printf '%s\n' 'ok <stdin> · ordinary' '1 passed, 1 failed, 0 file errors' | cmp - out
printf '%s\n' '<stdin>:4:19: FAIL example (returned false)' '  (= (value) 42)' \
  '  expected: 42' '    actual: 43' | cmp - err
run 0 "$examples" --filter ordinary -
printf '%s\n' 'ok <stdin> · ordinary' '1 passed, 0 failed, 0 file errors' | cmp - out

usage() {
  run 2 "$source" "$@"
  [[ ! -s out ]] || false
  grep -q '^Usage: dx test ' err
}
usage - -
usage - .
usage --stdin-file
usage --stdin-file a.txt
usage --stdin-file a.md b.md
usage --stdin-file a.md --stdin-file b.dx
usage --stdin-file a.dx -
usage a.dx --stdin-file b.dx
usage --stdin-import
usage --stdin-import a.dx
usage --stdin-import a.md b.dx
usage --stdin-import a.dx b.md
usage --stdin-import a.dx b.dx c.dx
usage --stdin-import a.dx b.dx --stdin-file c.dx
usage --stdin-import a.dx b.dx -
usage --stdio --stdin-import a.dx b.dx
usage --markdown --stdin-import a.dx b.dx

mkdir .input
printf '%s' '(export/fn two [] i32/T 2)' >.input/value.dx
loose='(import value) (test "two" (= (value/two) 2))'
run 1 "$loose" -
grep -Fq 'value.dx' err
run 0 "$loose" --workspace .input -
printf 'ok <stdin> · two\n1 passed, 0 failed, 0 file errors\n' | cmp - out

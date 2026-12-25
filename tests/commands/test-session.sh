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
printf '%s' '(library "numbers" (expose math))' >.input/provider/dx.lib
printf '%s' '(fn two [] i32/T 2)' >.input/provider/math.dx
printf '%s' '(library "app" (depend n (path "../provider")))' >.input/app/dx.lib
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

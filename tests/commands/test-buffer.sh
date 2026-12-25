#!/usr/bin/env bash
# Checks that an editor buffer uses the library layout without replacing saved inputs or test records.
set -euCo pipefail
[[ $# == 2 && $1 == --compiler && -f $2 ]] || exit 2
compiler=$2
if [[ $compiler != /* ]]; then compiler=$PWD/$compiler; fi
repo=$(cd -P -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx buffer tests.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_COMPILER=$compiler DX_CACHE_DIR="$PWD/cache"
mkdir -p .input/app .input/provider
printf '%s' '(library "numbers" (expose math))' >.input/provider/lib.dx
printf '%s' '(fn two [] i32/T 2)' >.input/provider/math.dx
printf '%s' '(library "app" (depend n (path "../provider")))' >.input/app/lib.dx
printf '%s' '(fn three [] i32/T 3)' >.input/app/local.dx
file=.input/app/probe.test.dx
args=(--workspace .input --stdin-file "$file")
probe='(import local)
(import n/math)
(test "sum" (= (+ (math/two) (local/three)) 5))'
run() {
  local expected=$1 input=$2 status=0
  shift 2
  printf '%s' "$input" | "$repo/dx" test "$@" >|out 2>|err || status=$?
  if [[ $status != "$expected" ]]; then cat out err >&2; exit 1; fi
  if (( !status )); then [[ ! -s err ]]; fi
}
run 1 "$probe" --stdin-file "$file"
[[ ! -s out ]]
printf '%s\n' '../provider/lib.dx: outside the granted directory' | cmp - err
run 1 "$probe" --workspace .input/provider --stdin-file "$file"
[[ ! -s out ]]
printf 'Expected an entry inside the granted workspace\n' | cmp - err
run 0 "$probe" "${args[@]}"
printf 'ok %s · sum\n1 passed, 0 failed, 0 file errors\n' "$file" | cmp - out
[[ ! -e $file ]]
records=("$DX_CACHE_DIR"/dx-tests-v4/*.bin)
[[ ! -e ${records[0]} ]]

# Populate the saved listing independently of the execution host's module cache.
printf '%s' '(test "saved" true)' >"$file"
run 0 '' --workspace .input "$file"
printf 'ok %s · saved\n1 passed, 0 failed, 0 file errors\n' "$file" | cmp - out
run 0 '' --workspace .input --list "$file"
printf '%s:1:15 saved\n' "$file" | cmp - out
records=("$DX_CACHE_DIR"/dx-tests-v4/*.bin)
[[ ${#records[@]} == 1 && -s ${records[0]} ]]
record=${records[0]}
cp "$record" saved
touch -t 200001010000 "$record" saved
ln "$record" original
run 0 "$probe" "${args[@]}" --list
printf '%s:3:13 sum\n' "$file" | cmp - out
run 1 "${probe/ 5)/ 6)}" "${args[@]}"
printf '0 passed, 1 failed, 0 file errors\n' | cmp - out
printf '%s\n' "$file:3:13: FAIL sum (returned false)" '  (= (+ (math/two) (local/three)) 6)' \
  '  expected: 6' '    actual: 5' | cmp - err
run 1 "${probe/math\/two/math/absent}" "${args[@]}"
[[ ! -s out ]]
printf "%s:3:20: unbound name 'math/absent'\n" "$PWD/$file" | cmp - err
run 1 "$probe" --workspace .input/provider --stdin-file "$file" --list
[[ ! -s out ]]
printf 'Expected an entry inside the granted workspace\n' | cmp - err
printf '%s' '(test "saved" true)' | cmp - "$file"
[[ $record -ef original && ! $record -nt saved && ! saved -nt $record ]]
cmp saved "$record"

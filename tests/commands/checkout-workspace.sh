#!/usr/bin/env bash
# Exercises library test batches and provider edits with only a seed in the checkout.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" || verified_test_checkout || exit 0
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
# A target lookup can unwind its local variables before the subshell runs its exit trap.
mkdir command 'keep me' 'temporary files'
printf '%s\n' '(library "app" (target hello (command "main.dx")))' >command/lib.dx
cd command
status=0
work="$PWD/../keep me" TMPDIR="$PWD/../temporary files" \
  ../dx run --target absent >out 2>err || status=$?
[[ $status == 1 && ! -s out ]] || exit 1
printf "%s\n" "lib.dx:1:1: unknown target 'absent'" | cmp - err
cd ..
[[ -d 'keep me' && ! -e node-called ]] || exit 1
left=$(find 'temporary files' "$DX_CACHE_DIR" -name '.dx-tool-*' -o -name '.run.*')
[[ -z $left ]] || { echo "Leaked temporary paths: $left" >&2; exit 1; }
if "$verified" && (( BASH_VERSINFO < 5 )); then exit 0; fi
mkdir consumer provider
printf '%s\n' '(library "app" (depend dep (path "../provider")))' >consumer/lib.dx
printf '%s\n' '(library "numbers" (expose api))' >provider/lib.dx
printf '%s\n' '(import dep/api) (test "dependency" (= (compile (api/answer)) 42))' >consumer/use.test.dx
printf '%s\n' '(import dep/api) (test "second" (= (api/answer) 42))' >consumer/two.test.dx
change() {
  printf '(fn answer [] i32/T %s)\n' "$1" >provider/api.dx
  touch -t 200001010000 provider/api.dx
}
both=$'ok consumer/two.test.dx · second\nok consumer/use.test.dx · dependency\n2 passed, 0 failed, 0 file errors\n'
check() {
  change 42
  invoke 0 "$both" test "$@" --workspace . consumer
  [[ ! -s err ]] || exit 1
  invoke 0 $'consumer/two.test.dx:1:33 second\n' test "$@" --workspace . --list --filter second consumer
  invoke 0 $'ok consumer/use.test.dx · dependency\n1 passed, 0 failed, 0 file errors\n' \
    test "$@" --workspace . --filter dependency consumer/use.test.dx
  change 43
  invoke 1 $'0 passed, 2 failed, 0 file errors\n' test "$@" --workspace . consumer
  grep -Fxq 'consumer/two.test.dx:1:33: FAIL second (returned false)' err
  grep -Fxq 'consumer/use.test.dx:1:37: FAIL dependency (returned false)' err
  [[ $(grep -Fxc '    actual: 43' err) == 2 ]] || exit 1
  change 42
  invoke 0 "$both" test "$@" --workspace . consumer/two.test.dx consumer/use.test.dx
}
check
check --compiler "$compiler"
# Keep a separate filtered entry alongside the two complete suites.
tables=("$DX_CACHE_DIR"/portable/dx-test-v1/*.library)
[[ ${#tables[@]} -eq 3 ]] || exit 1
mkdir originals
ln "${tables[@]}" originals/
invoke 0 "$both" test --compiler "$compiler" --workspace . consumer/two.test.dx consumer/use.test.dx
for file in "${tables[@]}"; do [[ $file -ef originals/${file##*/} ]] || exit 1; done
[[ ! -e lib/test-record.wasm && ! -s err ]] || exit 1
# A virtual Markdown page uses the library without a directory discovery plan.
printf '%s\n' '```dx' '(import dep/api)' '(test "page" (= (api/answer) 42))' '```' |
  invoke 0 $'ok consumer/example.md · page\n1 passed, 0 failed, 0 file errors\n' \
    test --workspace . --stdin-file consumer/example.md
[[ ! -e consumer/example.md && ! -s err ]] || exit 1

# Named entries also work with the portable scalar relay and a seed-only checkout.
draft='(import dep/api) (fn answer [] i32/T (compile (api/answer)))'
printf '%s' "$draft" | invoke 0 '' check --workspace . --stdin-file consumer/draft.dx
[[ ! -s err ]] || exit 1
printf '%s' "$draft" | invoke 0 '' build --workspace . --module --stdin-file consumer/draft.dx -o draft.wasm
[[ ! -s err && ! -e consumer/draft.dx ]] || exit 1
wasmtime run --invoke answer draft.wasm 2>invoke.err | grep -Fxq 42

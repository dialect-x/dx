#!/usr/bin/env bash
# Checks portable saved suites, filter reuse and dependency edits with only a seed in lib.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
"$verified" && (( BASH_VERSINFO >= 5 )) || exit 0
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
mkdir -p "$DX_CACHE_DIR/dx-test-v1"
printf untouched >"$DX_CACHE_DIR/dx-test-v1/marker"
cat >suite.test.dx <<'DX'
(import dep)
(test "compiled" (= (compile (dep/value)) 42))
(test "runtime" (= (dep/value) 42))
DX
change() {
  printf '(fn value [] i32/T %s)' "$1" >dep.dx
  touch -d @1 dep.dx
}
passes() {
  invoke 0 "ok suite.test.dx · $1
1 passed, 0 failed, 0 file errors
" test --filter "$1" suite.test.dx
  [[ ! -s err ]]
}
fails() {
  invoke 1 $'0 passed, 1 failed, 0 file errors\n' test --filter "$1" suite.test.dx
  grep -Fxq "suite.test.dx:$2: FAIL $1 (returned false)" err
  grep -Fxq '  expected: 42' err
  grep -Fxq '    actual: 43' err
}
change 42
passes runtime
passes compiled
tables=$DX_CACHE_DIR/portable/dx-test-v1
files=("$tables"/*.wasm)
[[ ${#files[@]} == 2 ]]
# Hard links preserve the original inodes if either filter unnecessarily republishes a table.
ln "${files[0]}" first
ln "${files[1]}" second
passes runtime
passes compiled
[[ first -ef ${files[0]} && second -ef ${files[1]} ]]
change 43
fails runtime 3:17
fails compiled 2:18
change 42
invoke 0 $'ok suite.test.dx · compiled\nok suite.test.dx · runtime\n2 passed, 0 failed, 0 file errors\n' test suite.test.dx
[[ ! -s err ]]
export DX_COMPILER=$compiler
passes runtime
change 43
fails runtime 3:17
[[ ! -e lib/test-host && ! -e lib/test-wrapper.wasm && ! -d $DX_CACHE_DIR/portable/dx-compiler-v1 ]]
printf untouched | cmp - "$DX_CACHE_DIR/dx-test-v1/marker"
[[ $(ls -A "$DX_CACHE_DIR/dx-test-v1") == marker ]]

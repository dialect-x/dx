#!/usr/bin/env bash
# Runs ordered batches with only a compiler seed and no installed test helpers.
set -euo pipefail
source "$(dirname -- "$0")/tool-checkout.sh"
verified_test_checkout || exit 0
cp "$compiler" lib/dx.wasm
unset DX_COMPILER
export DX_CACHE_DIR="$work/cache"
mkdir -p 'batch/sub dir'
cd batch
ln -s "$work/node-called" node-called
printf '%s\n' '(test "beta" true)' >b.test.dx
printf '%s\n' '(test "alpha" true)' '(test "broken" false)' >a.test.dx
printf '%s\n' '(test "oops" 1)' >err.test.dx
printf '%s\n' '; @example' '; ```dx' '; (test "doc" true)' '; ```' '(fn sample [] bool/T true)' >example.dx
mixed() {
  invoke 1 $'ok b.test.dx · beta\nok example.dx · doc\nok a.test.dx · alpha\n3 passed, 1 failed, 1 file error\n' \
    test "$@" b.test.dx example.dx err.test.dx a.test.dx b.test.dx
  printf '%s\n' 'err.test.dx:1:14: test expects bool/T, got i32/T' \
    'a.test.dx:2:16: FAIL broken (returned false)' '  false' | cmp - err
}
mixed --jobs 2
mixed --compiler "$compiler" --jobs 1
rm err.test.dx
printf '%s\n' '(test "alpha" true)' >a.test.dx
printf '%s\n' '(export/fn value [] i32/T 42)' >'sub dir/dep.dx'
printf '%s\n' '(import dep)' '(test "gamma" (= (compile (dep/value)) 42))' >'sub dir/c.test.dx'
touch -t 200001010000 'sub dir/dep.dx'
all=$'ok a.test.dx · alpha\nok b.test.dx · beta\nok sub dir/c.test.dx · gamma\n3 passed, 0 failed, 0 file errors\n'
invoke 0 "$all" test
[[ ! -s err ]] || exit 1
tables=("$DX_CACHE_DIR"/portable/dx-test-v1/*.wasm)
[[ ${#tables[@]} -ge 3 && -f ${tables[0]} ]] || exit 1
mkdir originals
ln "${tables[@]}" originals/
invoke 0 "$all" test
for file in "${tables[@]}"; do [[ $file -ef originals/${file##*/} ]] || exit 1; done
invoke 0 $'ok sub dir/c.test.dx · gamma\n1 passed, 0 failed, 0 file errors\n' test --filter gamma .
printf '%s\n' '(export/fn value [] i32/T 43)' >'sub dir/dep.dx'
touch -t 200001010000 'sub dir/dep.dx'
invoke 1 $'ok a.test.dx · alpha\nok b.test.dx · beta\n2 passed, 1 failed, 0 file errors\n' test .
grep -Fxq '    actual: 43' err
[[ ! -e "$DX_CACHE_DIR/dx-test-v1" && ! -e "$work/lib/test-files.wasm" ]] || exit 1

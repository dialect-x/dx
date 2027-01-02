#!/usr/bin/env bash
# Checks scalar substitution through file, stdin and test compilation.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx scalar 🙂-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
source "$repo/tests/commands/binary.sh"
dx=$repo/dx
fixture=$repo/tests/fixtures/compile-values
export DX_SCALAR_HOST=replay DX_COMPILE_PROBE=yes DX_CACHE_DIR=$PWD/cache
entry=$PWD/'value "α".dx'
cp "$fixture/values.dx" "$entry"
"$dx" build --module "$entry" -o - >file.wasm
for name in values fib badge literal defaults; do
  "$dx" build --module - <"$fixture/$name.dx" >"$name.wasm"
done
cmp file.wasm values.wasm
printf '%s' '(export/fn answer [] i32/T 6765)' | "$dx" build --module - >answer.wasm
cmp fib.wasm answer.wasm
cmp badge.wasm literal.wasm
{
  binary_module values
  echo '(assert_return (invoke "answer") (i32.const 6765))'
  echo '(assert_return (invoke "large") (i64.const -9007199254740993))'
  echo '(assert_return (invoke "flag") (i32.const 1))'
  binary_module defaults
  echo '(assert_return (invoke "zero") (i32.const 0))'
  echo '(assert_return (invoke "wide") (i64.const 0))'
  echo '(assert_return (invoke "flag") (i32.const 0))'
  echo '(assert_return (invoke "empty") (i32.const 1))'
} >values.wast
wasmtime wast -W gc=y,function-references=y,tail-call=y values.wast

"$dx" test --stdin-file "$entry" <"$entry" >named
"$dx" test - <"$entry" >anonymous
printf '%s\n' '(test "first" true)' >first.dx
printf '%s\n' '(test "last" true)' >last.dx
"$dx" test --jobs 2 "$PWD/first.dx" "$entry" "$PWD/last.dx" >batch
for report in named anonymous batch; do
  grep -Fq ' · values' "$report"
done
for report in named anonymous; do
  grep -Fxq '1 passed, 0 failed, 0 file errors' "$report"
done
grep -Fq ' · first' batch
grep -Fq ' · last' batch
grep -Fxq '3 passed, 0 failed, 0 file errors' batch

# Checking the unused expression succeeds, but emission evaluates it.
"$dx" check - <"$fixture/oversized.dx"
cat "$fixture/oversized.dx" "$fixture/fib.dx" >invalid.dx
status=0
"$dx" build --module - <invalid.dx >invalid.wasm 2>error || status=$?
[[ $status == 1 && ! -s invalid.wasm ]] || false
grep -Fxq '<stdin>:1:24: expected at most 128 compile-time UTF-16 code units' error

#!/usr/bin/env bash
# Rebuilds one source path and checks recovery after compile-time failures.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx scalar 🙂-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
export DX_CACHE_DIR=$PWD/cache DX_SCALAR_HOST=replay DX_COMPILE_PROBE=yes
dx=$repo/dx
main=$PWD/main.dx
output=$PWD/output.wasm
fib=$repo/tests/fixtures/compile-values/fib.dx
printf '%s\n' '(import std/cli)' '(fn main [] unit/T (cli/println (answer)))' >command
printf '%s\n' '(export/fn answer [] i32/T 7)' >main.dx
cat command >>main.dx
"$dx" run "$main" >initial
printf '7\n' | cmp - initial

# Reuse the same cache and file after introducing a compile-time expression.
cat "$fib" command >|main.dx
printf '6765\n' >expected
for attempt in first second; do
  "$dx" run "$main" >"$attempt"
  cmp expected "$attempt"
done
"$dx" run --source-map "$main" >mapped
cmp expected mapped
"$dx" build --source-map "$main" -o "$output"
cp "$output.map" saved.map
"$dx" build "$main" -o - >saved.wasm
printf 'build\nbuild\n' | "$dx" build --stdio "$main" -o "$output" >builds
printf '%s\n' '{"ok":true}' '{"ok":true}' | cmp - builds
cmp saved.wasm "$output"

reject_build() {
  local expected=$1 status=0
  shift
  "$dx" build "$@" >|failed.wasm 2>|diagnostic || status=$?
  [[ $status == 1 && ! -s failed.wasm ]] || false
  grep -Fxq "$expected" diagnostic
}
printf '%s\n' '(export/fn answer [] i32/T (compile (i32/div 1 0)))' >trap.dx
cat trap.dx >|main.dx
printf '\n' >>main.dx
cat command >>main.dx
printf '%s\n' '(test "bad" (= 1 (answer)))' >>main.dx
"$dx" check "$main"
"$dx" test --list "$main" >listing
grep -Fq ' bad' listing
reject_build '<stdin>:1:29: compile-time expression trapped' --module - <trap.dx
printf '%s\n' '(global two i32/T (+' '  (compile (i32/div 1 0))' '  (compile (i32/div 2 0))))' >operands.dx
cat "$fib" >>operands.dx
reject_build '<stdin>:2:4: compile-time expression trapped' --module - <operands.dx
reject_build "$main:1:29: compile-time expression trapped" "$main" -o "$output"
cmp saved.wasm "$output"
printf 'list\ntest\nlist\n' | "$dx" test --stdio "$main" >replies
"$dx" build "$repo/tests/fixtures/compile-refresh/check.dx" -o check.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --dir . check.wasm

printf '%s' '(test "isolated" (compile (= 6 (* 2 3))))' | "$dx" test --filter isolated - >isolated
grep -Fq ' · isolated' isolated
grep -Fxq '1 passed, 0 failed, 0 file errors' isolated
printf '%s\n' '(fn spin [] i32/T (spin))' '(export/fn answer [] i32/T (compile (spin)))' >spin.dx
reject_build '<stdin>:2:29: compile-time fuel exhausted' --module - <spin.dx
"$dx" build --module - <"$fib" >recovered.wasm
printf '%s' '(export/fn answer [] i32/T 6765)' | "$dx" build --module - >literal.wasm
cmp recovered.wasm literal.wasm

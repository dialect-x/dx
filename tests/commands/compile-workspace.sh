#!/usr/bin/env bash
# Checks dependency edits and the batched compile-time exchange through the standalone compiler.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx scalar 🙂-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd -P "$work"
source "$repo/tests/commands/binary.sh"
export DX_CACHE_DIR=$PWD/cache DX_SCALAR_HOST=replay
fixture=$repo/tests/fixtures/compile-workspace
features=gc=y,function-references=y,tail-call=y,exceptions=y
"$repo/dx" build "$fixture/exchange.dx" -o exchange.wasm
mkdir app api
printf '%s' '(library "app" (depend dep (path "../api")))' >app/lib.dx
printf '%s' '(library "api" (expose math))' >api/lib.dx
printf '%s' '(export/fn n [] i32/T 41)' >api/math.dx
printf '%s\n%s' '(import dep/math)' '(export/fn answer [] i32/T (compile (+ 1 (math/n))))' >app/client.dx
build() {
  "$repo/dx" build --workspace "$PWD" --module "$PWD/app/client.dx" -o - >"$1.wasm"
}
compiler() {
  local mode=$1
  shift
  local args=()
  if [[ $mode ]]; then args=(--env "DX_SCALAR_HOST=$mode"); fi
  wasmtime run -W "$features" -O gc-heap-initial-size=134217728 "${args[@]}" \
    --dir "$PWD::." --dir "$repo/std::std" "$DX_COMPILER" --std-preopen --entry app/client.dx --library "$@"
}
request() {
  local status=0
  compiler "$2" module >"$1.frames" || status=$?
  [[ $status == 4 ]] || false
  wasmtime run -W "$features" --dir . exchange.wasm "$1"
}
reject() {
  local name=$1 status=0 mode=replay
  if [[ $name == unsupported ]]; then mode=; fi
  compiler "$mode" module >"$name.out" 2>"$name.err" || status=$?
  [[ $status == 1 && ! -s $name.out ]] || false
  grep -Fxq "$2" "$name.err"
}
changed='compile-time input changed during evaluation'
build original
printf '%s' 'not a reply' | compiler replay check >check.out
reject unsupported 'app/client.dx:2:29: compile requires a build-time evaluator' </dev/null
request initial once </dev/null
compiler replay module <initial.json >replayed.wasm
cmp original.wasm replayed.wasm
for name in wrong-id wrong-source; do
  reject "$name" "app/client.dx:2:29: $changed" <"$name.json"
done
reject leading-zero 'app/client.dx:2:29: invalid compile-time result' <leading-zero.json
reject ambiguous 'app/client.dx:2:29: invalid compile-time reply' <ambiguous.json
printf '%s' '(export/fn n [] i32/T 42)' >|api/math.dx
reject edited "app/client.dx:2:29: $changed" <initial.json
build edited

# The one-shot compiler reads a proposed dependency from stdin without a scalar relay.
printf '%s\n' '(import dep/math)' '(export/fn answer [] i32/T (+ 1 (math/n)))' >|app/client.dx
printf '%s' '(export/fn n [] i32/T 41)' | compiler '' module -- --import-buffer api/math.dx "$PWD" "$repo" >buffered.wasm
printf '%s' '(export/fn n [] i32/T 42)' | cmp - api/math.dx
printf '%s\n' '(import dep/math)' '(import std/cli)' '(fn main [] unit/T (cli/println (math/n)))' >|app/client.dx
printf '%s' '(export/fn n [] i32/T 73)' | compiler '' build -- --import-buffer api/math.dx "$PWD" "$repo" >command.wasm
wasmtime command.wasm | grep -Fxq 73
printf '%s' '(export/fn n [] i32/T 42)' | cmp - api/math.dx

printf '%s' '(export/fn answer [] i32/T 44)' >|app/client.dx
reject replaced "$changed" <initial.json

printf '%s' '(export/fn label [] text/T (compile (ref/cast text/T (u16-array/literal 0 55296 33 56320 65535))))' >|app/client.dx
request text once </dev/null
reject invalid 'app/client.dx:1:29: invalid compile-time result' <invalid.json
compiler replay module <units.json >label.wasm

# Both leaves must arrive together before their parent can be evaluated.
printf '%s' '(export/fn answer [] i32/T (compile (+ (compile 21) (compile 21))))' >|app/client.dx
request siblings once </dev/null
cmp left.wasm right.wasm
reject swapped "app/client.dx:1:41: $changed" <swapped.json
for name in duplicate mixed; do
  reject "$name" "app/client.dx:1:54: $changed" <"$name.json"
done
request parent replay <pair.json
compiler replay module <complete.json >complete.wasm
build nested
cmp complete.wasm nested.wasm
reject failed 'app/client.dx:1:54: second evaluation failed' <failed.json
printf '\n' >>app/client.dx
reject stale "app/client.dx:1:41: $changed" <complete.json

{
  for name in initial left right parent; do
    expected=42
    if [[ $name == left || $name == right ]]; then expected=21; fi
    binary_module "$name"
    echo "(assert_return (invoke \"value\") (i32.const $expected))"
  done
  for name in original edited buffered nested; do
    expected=42
    if [[ $name == edited ]]; then expected=43; fi
    binary_module "$name"
    echo "(assert_return (invoke \"answer\") (i32.const $expected))"
  done
  binary_module units
  echo '(register "expression")'
  binary_module label
  echo '(register "replayed")'
  cat "$fixture/units.wast"
} >exchange.wast
wasmtime wast -W "$features" exchange.wast

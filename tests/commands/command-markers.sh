#!/usr/bin/env bash
# Checks marker identity with separate command and module builds.
set -euCo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/dx-command-markers.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cd "$work"
source "$repo/tests/commands/binary.sh"
export DX_CACHE_DIR=$work/cache
fixture=$repo/tests/fixtures/markers
features=gc=y,function-references=y,tail-call=y
cp "$fixture"/{bridge,collision,input,model}.dx .
cp input.dx rival.dx
cp model.dx other.dx
"$repo/dx" build "$fixture/generate.dx" -o generate.wasm
wasmtime run -W "$features" --dir . generate.wasm
build() {
  local name=$1
  shift
  "$repo/dx" build "$@" "$name.dx" -o "$name.raw"
  wasm-tools strip -d '^name$' "$name.raw" >"$name.wasm"
}
for name in local dead exported made classified read next deep; do
  build "$name"
done
cmp local.wasm dead.wasm
for name in bridge library collision provider-input provider-rival; do
  build "$name" --module
done
for name in node flags {text,byte-array}-{send,receive}; do
  build "$name-first" --module
  build "$name-other" --module
  cmp "$name-first.wasm" "$name-other.wasm"
done

run() {
  binary_module "$1"
  echo '(assert_return (invoke "_start"))'
  echo "(assert_return (get \$sink \"count\") (i32.const $(($# - 1))))"
  if (( $# == 3 )); then
    echo "(assert_return (get \$sink \"first\") (i32.const $2))"
  fi
  echo "(assert_return (get \$sink \"value\") (i32.const ${!#}))"
  echo '(assert_return (invoke $sink "reset"))'
}
{
  cat "$fixture/report.wast"
  run local 41 42
  binary_module library
  echo '(register "host")'
  binary_module exported
  echo '(register "command")'
  binary_module bridge
  echo '(assert_return (invoke "test") (i32.const 41))'
  run made 41
  run classified 42
  binary_module collision
  echo '(assert_return (invoke "inspect" (i32.const 0)) (i32.const 0))'
  echo '(assert_return (invoke "inspect" (i32.const 1)) (i32.const 1))'
  binary_module node-first
  echo '(assert_return (invoke "answer" (i32.const 42)) (i32.const 42))'
  binary_module flags-first
  echo '(assert_return (invoke "test" (i32.const 0)) (i32.const 0))'
  echo '(assert_return (invoke "again" (i32.const 1)) (i32.const 1))'
  echo '(assert_return (invoke "verify") (i32.const 0))'

  binary_module provider-input
  echo '(register "host")'
  run read 41
  run next 42
  run deep 43
  binary_module provider-rival
  echo '(register "host")'
  for name in read next deep; do
    echo '(assert_unlinkable'
    binary_module "$name"
    echo '"incompatible import type")'
  done
} >markers.wast
wasmtime wast -W "$features" markers.wast
for kind in text byte-array; do
  width=i16
  if [[ $kind == byte-array ]]; then width=i8; fi
  {
    binary_module "$kind-send-first"
    echo '(register "host")'
    binary_module "$kind-receive-other" '$receiver'
    echo '(register "client")'
    sed "s/(mut i16)/(mut $width)/" "$fixture/packed.wast"
  } >"$kind.wast"
  wasmtime wast -W "$features" "$kind.wast"
done

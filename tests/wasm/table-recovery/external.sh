{
  for module in external external-read; do
    cat "$fixtures/external-host.wast"
    binary_module "$module" '$client'
    cat <<'WAST'
(register "client")
(module
  (import "client" "read" (func $read (param i32) (result externref)))
  (import "host" "same" (func $same (param externref) (result i32)))
  (func (export "initial") (result i32) i32.const 1 call $read call $same))
(assert_return (invoke "initial") (i32.const 1))
(assert_return (invoke $host "set" (ref.extern 7)))
(assert_return (invoke $client "read" (i32.const 0)) (ref.extern 7))
(assert_trap (invoke $client "read" (i32.const 2)) "out of bounds table access")
WAST
  done
  for module in external external-all; do
    "${engine[@]}" --dir "$work::." "$work/check.wasm" "$module.wasm"
    cat "$fixtures/external-host.wast"
    binary_module "$module" '$client'
    cat "$fixtures/external.wast"
  done
} >"$work/external.wast"
wasmtime wast -W gc=y,function-references=y "$work/external.wast"

source "$work/native.sh"
if [[ -f $sdk/include/wasmtime.h ]]; then
  build_native opaque "$work/opaque.c"
  "$work/opaque" read "$work/external-read.wasm"
  "$work/opaque" local "$work/external.wasm" "$work/external-all.wasm"
fi

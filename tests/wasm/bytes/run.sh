build_checker header.dx order.dx variable.dx
cp tests/wasm/bytes/{pattern,field,leb,literal}.dx "$work/"
compile_fixture literal.dx >"$work/literal.wasm"
compile_fixture pattern.dx header.dx >"$work/pattern.wasm"
compile_fixture field.dx std/*.dx >"$work/field.wasm"
compile_fixture leb.dx std/*.dx >"$work/leb.wasm"
{
  binary_module field
  "${engine[@]}" --preload "pattern=$work/pattern.wasm" --preload "field=$work/field.wasm" \
    --preload "literal=$work/literal.wasm" --preload "leb=$work/leb.wasm" "$work/check.wasm"
} >"$work/field.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/field.wast"

# Fit the input and final text without a second array of 32-bit units.
{
  binary_module field
  echo '(assert_return (invoke "dense-hex") (i32.const 524288))'
} >"$work/hex.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y \
  -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-may-move=n "$work/hex.wast"

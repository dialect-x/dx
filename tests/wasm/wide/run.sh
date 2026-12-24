# The portable modules must link and run without the wide arithmetic proposal.
cp tests/wasm/wide/*.dx "$work/"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture check.dx native.dx std/*.dx >"$work/check.wasm"
compile_fixture native.dx std/*.dx >"$work/native.wasm"
{
  binary_module provider
  echo '(register "provider")'
  binary_module check
  echo '(assert_return (invoke "run") (i32.const 1))'
} >"$work/portable.wast"
{
  binary_module native
  echo '(assert_return (invoke "run") (i32.const 1))'
} >"$work/native.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,wide-arithmetic=n "$work/portable.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,wide-arithmetic=y "$work/native.wast"

# Keep the generic callback alias in a separate module for both compiler interfaces.
cp -R tests/wasm/function-refs/{lib,provider.dx,check.dx} "$work/"
compile_fixture provider.dx lib/optional.dx >"$work/provider.wasm"
compile_fixture check.dx >"$work/check.wasm"
{
  binary_module provider
  echo '(register "provider")'
  binary_module check
  cat tests/wasm/function-refs/check.wast
} >"$work/function-refs.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/function-refs.wast"

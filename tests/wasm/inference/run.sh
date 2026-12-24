build_driver inference/generate
cat tests/wasm/inference/provider.dx >"$work/provider.dx"
"${engine[@]}" "$work/generate.wasm" >>"$work/provider.dx"
cp tests/wasm/inference/check.dx "$work/"
build_trace
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture check.dx std/*.dx >"$work/check.wasm"
{
  binary_module trace
  echo '(register "test")'
  binary_module provider '$provider'
  echo '(register "provider")'
  binary_module check
  cat tests/wasm/inference/check.wast
} >"$work/inference.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/inference.wast"

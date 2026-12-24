# Links the provider with the mock WASI table and executes the dX assertions.
cp tests/wasm/stdin/{provider,host,check}.dx "$work/"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture check.dx host.dx std/*.dx >"$work/check.wasm"
{
  cat tests/wasm/stdin/host.wast
  binary_module provider
  echo '(register "provider")'
  binary_module check
  cat tests/wasm/stdin/check.wast
} >"$work/stdin.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728 "$work/stdin.wast"

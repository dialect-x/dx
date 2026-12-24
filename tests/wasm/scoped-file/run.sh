# Links the provider with the mock WASI table and executes the dX assertions.
cp tests/wasm/scoped-file/*.dx "$work/"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture check.dx host.dx reader.dx writer.dx std/*.dx >"$work/check.wasm"
{
  cat "$work/wasi.wast"
  binary_module provider
  echo '(register "provider")'
  binary_module check
  cat tests/wasm/scoped-file/check.wast
} >"$work/scoped-file.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y -O gc-heap-initial-size=134217728 "$work/scoped-file.wast"

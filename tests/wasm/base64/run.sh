# Checks encoded output, rejected source and traps on invalid writes.
cp tests/wasm/base64/{bad,traps}.dx "$work/"
reject_fixture "argument 1 of 'codec/encode' expects byte-array/T, got text/T" bad.dx std/*.dx
run_provider api.dx reference.dx
compile_fixture traps.dx api.dx std/*.dx >"$work/traps.wasm"
{
  binary_module base64
  echo '(register "base64")'
  binary_module traps
  cat tests/wasm/base64/traps.wast
} >"$work/traps.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/traps.wast"

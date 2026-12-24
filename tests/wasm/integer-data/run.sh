build_driver integer-data/generate
"${engine[@]}" "$work/generate.wasm" >"$work/provider.dx"
if [[ $group == integer-command ]]; then
  printf '%s\n' '(fn main [] unit/T ())' '(export "copy" copy)' >>"$work/provider.dx"
  "${engine[@]}" --dir "$work::." "$selected" --entry provider.dx build >"$work/provider.wasm"
else
  compile_fixture provider.dx >"$work/provider.wasm"
fi
cp tests/wasm/integer-data/check.dx "$work/"
compile_fixture check.dx >"$work/check.wasm"
{
  binary_module provider
  echo '(register "provider")'
  binary_module check
  echo '(assert_return (invoke "check") (i32.const 198))'
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

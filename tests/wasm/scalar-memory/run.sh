build_driver scalar-memory/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group" >"$work/assertions.wast"
if [[ $group == scalar-command ]]; then
  "${engine[@]}" --dir "$work::." "$selected" --entry provider.dx build >"$work/provider.wasm"
else
  compile_fixture provider.dx >"$work/provider.wasm"
fi
{
  cat tests/wasm/scalar-memory/host.wast
  binary_module provider
  cat "$work/assertions.wast"
} >"$work/scalar.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/scalar.wast"

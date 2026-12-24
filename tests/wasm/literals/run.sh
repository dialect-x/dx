build_driver literals/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group" >"$work/assertions.wast"
build_trace
cp tests/wasm/literals/{guards,runtime}.dx "$work/"
if [[ $group == literal-command ]]; then
  export_provider guards answer visits
  export_provider runtime at length compare checked-index effect outside nested-use shadow-use negative past empty checked use changed order
  compile_provider constants
else
  cp tests/wasm/literals/absent.dx "$work/"
  compile_fixture absent.dx >"$work/absent.wasm"
fi
for name in expressions aliases guards runtime; do compile_provider "$name"; done
if [[ $group == literal-command ]]; then cmp "$work/expressions.wasm" "$work/constants.wasm"; fi
{
  # Modules retain declared imports, while commands must drop both unreachable imports.
  if [[ $group != literal-command ]]; then
    binary_module absent
    echo '(register "absent") (register "missing")'
  fi
  binary_module expressions
  cat "$work/assertions.wast"
  binary_module aliases
  echo '(assert_return (invoke "length") (i32.const 3))'
  binary_module trace
  echo '(register "host")'
  binary_module guards
  echo '(assert_return (invoke "answer") (i32.const 42))'
  echo '(assert_return (invoke "visits") (i32.const 1))'
  binary_module runtime
  cat tests/wasm/literals/runtime.wast
} >"$work/literals.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/literals.wast"

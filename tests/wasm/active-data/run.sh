fixtures=tests/wasm/$suite
cp "$fixtures/"{literal,observe}.dx "$work/"
cat "$fixtures/"{overlap,local}.dx >"$work/local.dx"
cat "$fixtures/"{overlap,host}.dx >"$work/imported.dx"
for name in cross past maximum; do
  cat "$fixtures/host.dx" "$fixtures/$name.dx" >"$work/$name.dx"
  export_provider "$name"
done
if [[ $group != "$suite" ]]; then
  echo '(export "bytes" (memory heap))' >>"$work/literal.dx"
fi
export_provider literal
export_provider local text-check
export_provider imported text-check
compile_provider imported
if [[ $kind == --adapter ]]; then
  compile_fixture --modules literal local cross past maximum observe --
else
  compile_batch literal local cross past maximum
  compile_fixture observe.dx >"$work/observe.wasm"
fi
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." "$work/check.wasm"

{
  binary_module literal
  cat "$fixtures/host.wast"
  for name in local imported; do
    initial=0
    if [[ $name == imported ]]; then initial=99; fi
    binary_module "$name"
    echo '(register "client")'
    echo '(assert_return (get "observed") (i32.const 46))'
    echo '(assert_return (invoke "text-check") (i32.const 937))'
    binary_module observe
    echo "(assert_return (invoke \"initialized\" (i32.const $initial)) (i32.const 1))"
  done
  for name in cross past maximum; do
    echo "(module \$$name (memory (export \"bytes\") 1)"
    echo '  (func (export "last") (result i32) (i32.load8_u (i32.const 65535))))'
    echo '(register "host")'
    echo '(assert_trap'
    binary_module "$name"
    echo '"out of bounds memory access")'
    echo "(assert_return (invoke \$$name \"last\") (i32.const 0))"
  done
} >"$work/data.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/data.wast"

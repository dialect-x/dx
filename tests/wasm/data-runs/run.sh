wasm-tools parse tests/wasm/data-runs/reference.wat -o "$work/reference.wasm"
for name in scalar vector; do
  cp "tests/wasm/data-runs/$name.dx" "$work/"
  if [[ $group == data-command ]]; then
    echo '(fn main [] unit/T ())' >>"$work/$name.dx"
    "${engine[@]}" --dir "$work::." "$selected" --entry "$name.dx" build >"$work/$name.wasm"
  else
    compile_fixture "$name.dx" >"$work/$name.wasm"
  fi
done
cp tests/wasm/data-runs/check.dx "$work/"
compile_fixture check.dx >"$work/check.wasm"
# Register the unmodified command bytes so _start does not hide memory exports.
{
  for name in reference scalar vector; do
    binary_module "$name"
    printf '(register "%s")\n' "$name"
  done
  binary_module check
  echo '(assert_return (invoke "scalars") (i32.const 93))'
  echo '(assert_return (invoke "vectors") (i32.const 102))'
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

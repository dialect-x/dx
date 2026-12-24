build_driver literal-arrays/large
for name in large-packed large-dynamic; do
  "${engine[@]}" "$work/large.wasm" "$group" "$name" >"$work/$name.dx"
  compile_literal "$name"
done
# Leave room for the host interface but exclude a second payload or per-byte stores.
size=$(wc -c <"$work/large-packed.wasm")
if (( size >= 10001 + 2048 )); then
  echo "Large byte literal grew to $size bytes" >&2
  exit 1
fi
cp tests/wasm/literal-arrays/large-check.dx "$work/"
compile_fixture large-check.dx >"$work/large-check.wasm"
{
  binary_module large-packed
  echo '(register "packed")'
  echo '(assert_return (invoke "saved") (i32.const 297))'
  echo '(assert_trap (invoke "load") "out of bounds memory access")'
  binary_module trace
  echo '(register "host")'
  binary_module large-dynamic
  echo '(register "dynamic")'
  echo '(assert_return (invoke "formatted") (i32.const 10001))'
  binary_module large-check
  echo '(assert_return (invoke "fresh" (i32.const 0)) (i32.const 1))'
  echo '(assert_return (invoke "fresh" (i32.const 1)) (i32.const 1))'
  echo '(assert_return (invoke "records") (i32.const 1))'
  echo '(assert_return (invoke "chunks") (i32.const 1))'
} >"$work/large.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/large.wast"

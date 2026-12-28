# Use fresh memory for the directory after probing a path longer than a page.
cp tests/wasm/directory/*.dx "$work/"
for name in metadata stat provider check lexical; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
done
# The input and result fit together, but allocating a part per name would exhaust the heap.
binary_module lexical >"$work/lexical.wast" || exit 1
check_heap_i32 lexical normalized 1048576 1 65536
pair() {
  cat "$work/wasi.wast"
  binary_module "$1"
  echo '(register "provider")'
  binary_module "$2"
  echo '(assert_return (invoke "verify") (i32.const 1))'
}
{
  pair metadata stat
  pair provider check
} >"$work/directory.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/directory.wast"

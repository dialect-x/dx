# Use fresh memory for the directory after probing a path longer than a page.
cp tests/wasm/directory/*.dx "$work/"
for name in metadata stat provider check; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
done
pair() {
  cat tests/wasm/wasi.wast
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

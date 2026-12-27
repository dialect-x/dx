run_provider api.dx string.dx

# The input and text chunks fit when all siblings share one frame.
cp tests/wasm/json/writer.dx "$work/"
compile_fixture writer.dx std/*.dx >"$work/writer.wasm"
{
  binary_module writer
  echo '(assert_return (invoke "size" (i32.const 65536)) (i32.const 327681))'
} >"$work/writer.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
  -O gc-heap-initial-size=3145728,gc-heap-reservation=3145728,gc-heap-may-move=n "$work/writer.wast"

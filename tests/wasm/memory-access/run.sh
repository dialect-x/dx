fixtures=tests/wasm/$suite
cat "$fixtures/"{heap,word,byte}.dx >"$work/word.dx"
for name in single double; do
  cat "$fixtures/"{heap,byte,word,wide}.dx "$fixtures/$name.dx" >"$work/$name.dx"
done
cat "$fixtures/"{heap,wide,word,byte,stop}.dx >"$work/wide.dx"
cat "$fixtures/"{bounded,byte,order}.dx >"$work/order.dx"
cp "$fixtures/"{growth,library,buffers}.dx "$work/"
export_provider word read32 put32 read put
export_provider single read put read32 put32 read64 put64 get-f32 put-f32 copy
export_provider double read put read32 put32 read64 put64 get-f64 put-f64 copy
export_provider wide read64 put64 read32 put32 read put stop-read stop-store
export_provider order read put events ordered stop-address stop-value stop-read grow
export_provider growth count pages grow maybe-grow quit breakGrow
compile_provider growth
if [[ $kind == --adapter ]]; then
  compile_fixture --modules word single double wide order --
else
  compile_batch word single double wide order
fi
# The expression entry point returns the page count directly to the module host.
compile_fixture library.dx buffers.dx >"$work/library.wasm"
build_driver "$suite/check"
{
  for name in word single double wide order growth library; do
    binary_module "$name"
    "${engine[@]}" "$work/check.wasm" "$name"
  done
} >"$work/access.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/access.wast"

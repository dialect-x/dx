cp "tests/wasm/$suite/"{reader,recorder,node}.dx "$work/"
for name in continuation descriptors; do
  wasm-tools parse "tests/wasm/$suite/$name.wat" -o "$work/$name.wasm"
done
wasm-tools validate --features custom-descriptors "$work/descriptors.wasm"
export_provider reader buffer put defined-type-index
compile_provider reader std/*.dx
compile_fixture recorder.dx std/*.dx >"$work/recorder.wasm"
compile_fixture node.dx std/*.dx >"$work/node.wasm"
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." --preload "test=$work/recorder.wasm" --preload "reader=$work/reader.wasm" "$work/check.wasm"

status=0
wasm-tools validate --features custom-descriptors "$work/invalid.wasm" 2>"$work/invalid.err" || status=$?
if [[ $status != 1 ]] || ! grep -qi 'descriptor' "$work/invalid.err"; then
  cat "$work/invalid.err" >&2
  echo "Expected the validator to reject an array descriptor" >&2
  exit 1
fi
{
  binary_module fixture
  binary_module node
  binary_module linked
  echo '(assert_return (invoke "f") (i32.const 42))'
} >"$work/lookup.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/lookup.wast"

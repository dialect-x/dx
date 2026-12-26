# Stages the shared inspection code beside each driver's local modules.
cp "tests/wasm/$suite/"*.dx "$work/"
export_provider section-reader buffer put scanGroups
compile_provider section-reader std/*.dx
compile_fixture section-recorder.dx std/*.dx >"$work/recorder.wasm"
"${engine[@]}" --dir "$work::." --dir std::std "$driver" --std-preopen --entry check.dx build >"$work/check.wasm"
preloads=(--preload "test=$work/recorder.wasm" --preload "reader=$work/section-reader.wasm")
if [[ -f $work/status.wasm ]]; then preloads+=(--preload "status=$work/status.wasm"); fi
"${engine[@]}" --dir "$work::." "${preloads[@]}" "$work/check.wasm"

# Give each reader its own fixed heap so retained allocations cannot affect the next check.
compile_fixture small-heap.dx std/*.dx >"$work/small-heap.wasm"
check_reader_heap() {
  local operation=$1 count=$2 heap=$3
  {
    binary_module small-heap
    printf '(assert_return (invoke "%s") (i32.const %s))\n' "$operation" "$count"
  } >"$work/$operation.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O "gc-heap-initial-size=$heap,gc-heap-reservation=$heap,gc-heap-may-move=n" "$work/$operation.wast"
}

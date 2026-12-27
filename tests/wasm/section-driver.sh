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
binary_module small-heap >"$work/small-heap.wast" || exit 1

cp "tests/wasm/$suite/recorder.dx" "$work/"
export_provider section-reader buffer put
compile_provider section-reader std/*.dx
compile_fixture recorder.dx std/*.dx >"$work/recorder.wasm"
build_driver "$suite/check"
"${engine[@]}" --preload "test=$work/recorder.wasm" --preload "reader=$work/section-reader.wasm" "$work/check.wasm"

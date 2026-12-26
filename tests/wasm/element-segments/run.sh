wasm-tools parse "tests/wasm/$suite/table.wat" -o "$work/table.wasm"
"${engine[@]}" "$work/table.wasm"
cp "tests/wasm/$suite/reader.dx" "$work/"
export_provider reader buffer put read
compile_provider reader std/*.dx
build_driver "$suite/check"
build_trace
"${engine[@]}" --dir "$work::." --preload "test=$work/trace.wasm" --preload "reader=$work/reader.wasm" "$work/check.wasm"

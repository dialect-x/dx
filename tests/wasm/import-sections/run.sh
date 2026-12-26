cp "tests/wasm/$suite/recorder.dx" "$work/"
wasm-tools parse "$work/expanded-imports.wat" -o "$work/expanded.wasm"
wasm-tools parse "tests/wasm/$suite/compact.wat" -o "$work/compact.wasm"
wasm-tools parse "tests/wasm/$suite/group-status.wat" -o "$work/status.wasm"
wasm-tools validate "$work/expanded.wasm"
wasm-tools validate --features compact-imports "$work/compact.wasm"
export_provider section-reader buffer put scanGroups
compile_provider section-reader std/*.dx
compile_fixture recorder.dx std/*.dx >"$work/recorder.wasm"
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." --preload "test=$work/recorder.wasm" \
  --preload "reader=$work/section-reader.wasm" --preload "status=$work/status.wasm" "$work/check.wasm"

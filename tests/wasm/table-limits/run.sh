cp "tests/wasm/$suite/provider.dx" "$work/"
compile_provider provider
wasm-tools validate --features all "$work/provider.wasm"
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." "$work/check.wasm"

wasm-tools parse "$work/expanded-imports.wat" -o "$work/expanded.wasm"
wasm-tools parse "tests/wasm/$suite/compact.wat" -o "$work/compact.wasm"
wasm-tools parse "tests/wasm/$suite/group-status.wat" -o "$work/status.wasm"
wasm-tools validate "$work/expanded.wasm"
wasm-tools validate --features compact-imports "$work/compact.wasm"
source "$work/section-driver.sh"
check_heap_i32 small-heap expanded 3670016 8192
check_heap_i32 small-heap ranges 1048576 8192

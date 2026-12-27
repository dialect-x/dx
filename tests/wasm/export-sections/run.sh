wasm-tools parse "$work/reexport-kinds.wat" -o "$work/reexports.wasm"
wasm-tools validate "$work/reexports.wasm"
source "$work/section-driver.sh"
check_heap_i32 small-heap exports 3145728 12000

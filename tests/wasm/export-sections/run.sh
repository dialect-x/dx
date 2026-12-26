wasm-tools parse "$work/reexport-kinds.wat" -o "$work/reexports.wasm"
wasm-tools validate "$work/reexports.wasm"
source "$work/section-driver.sh"
check_reader_heap exports 12000 3145728

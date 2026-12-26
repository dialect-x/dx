wasm-tools parse "$work/reexport-kinds.wat" -o "$work/reexports.wasm"
wasm-tools validate "$work/reexports.wasm"
source "$work/section-driver.sh"

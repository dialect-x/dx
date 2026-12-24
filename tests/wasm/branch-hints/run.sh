build_driver branch-hints/check
modules=()
for name in plain hinted exits; do
  cp "tests/wasm/branch-hints/$name.dx" "$work/"
  compile_fixture "$name.dx" >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
wasm-tools print "$work/hinted.wasm" >"$work/hinted.wat"
"${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"

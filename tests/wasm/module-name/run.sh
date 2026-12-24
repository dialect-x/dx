cp tests/wasm/module-name/{named,anonymous,reader,sample}.dx "$work/"
build_driver module-name/check
compile_fixture reader.dx std/*.dx >"$work/reader.wasm"
compile_fixture sample.dx >"$work/sample.wasm"
for name in named anonymous; do
  compile_fixture "$name.dx" sample.dx >"$work/$name.wasm"
done
"${engine[@]}" --dir "$work::." --preload "reader=$work/reader.wasm" \
  --preload "named=$work/named.wasm" --preload "anonymous=$work/anonymous.wasm" "$work/check.wasm"

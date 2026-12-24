build_checker
build_trace
cp tests/wasm/record-fields/{model,update,constructor,context,generic}.dx "$work/"
modules=(--preload "host=$work/trace.wasm")
for name in update constructor context generic; do
  compile_fixture "$name.dx" model.dx >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
"${engine[@]}" "${modules[@]}" "$work/check.wasm"

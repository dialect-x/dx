build_driver depth/generate
"${engine[@]}" --dir "$work::." "$work/generate.wasm" "$group"
build_driver depth/check-binding
modules=()
for name in initializers initializers-explicit handlers transfers nested; do
  if [[ $group == binding-depth ]]; then
    cp "$work/$name.dx" "$work/main.dx"
    ./dx build --compiler "$selected" "$work/main.dx" -o "$work/binding-depth.wasm"
    cp "$work/binding-depth.wasm" "$work/$name.wasm"
  else
    compile_fixture "$name.dx" >"$work/$name.wasm"
  fi
  if [[ $name != initializers-explicit ]]; then modules+=(--preload "$name=$work/$name.wasm"); fi
done
cmp "$work/initializers.wasm" "$work/initializers-explicit.wasm"
"${engine[@]}" "${modules[@]}" "$work/check-binding.wasm"
if [[ $group == binding-depth ]]; then exit 0; fi
build_checker
build_driver trace module
modules=(--preload "test=$work/trace.wasm")
for name in siblings applications annotations records nullable; do
  imports=()
  case $name in annotations|records) imports=(std/{pair,equal,hash,order,bool}.dx) ;; esac
  compile_fixture "$name.dx" "${imports[@]}" >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
compile_fixture siblings-explicit.dx >"$work/siblings-explicit.wasm"
cmp "$work/siblings.wasm" "$work/siblings-explicit.wasm"
"${engine[@]}" "${modules[@]}" "$work/check.wasm"

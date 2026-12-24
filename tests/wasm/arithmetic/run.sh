build_generated
compile_fixture deep.dx >"$work/deep.wasm"
compile_fixture shadow.dx math.dx >"$work/shadow.wasm"
"${engine[@]}" --preload "test=$work/trace.wasm" --preload "deep=$work/deep.wasm" \
  --preload "shadow=$work/shadow.wasm" "$work/check.wasm"
reject_fixture 'i32/T.*bool/T' bad.dx

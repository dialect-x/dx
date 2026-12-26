build_generated
compile_fixture deep.dx >"$work/deep.wasm"
compile_fixture shadow.dx math.dx >"$work/shadow.wasm"
mkdir "$work/demo"
cp tests/wasm/arithmetic/demo/ops.dx "$work/demo/"
cp tests/wasm/arithmetic/operator.dx "$work/"
compile_fixture operator.dx demo/ops.dx >"$work/operator.wasm"
"${engine[@]}" --preload "test=$work/trace.wasm" --preload "deep=$work/deep.wasm" \
  --preload "shadow=$work/shadow.wasm" --preload "operator=$work/operator.wasm" --dir "$work::." "$work/check.wasm"
reject_fixture 'i32/T.*bool/T' bad.dx

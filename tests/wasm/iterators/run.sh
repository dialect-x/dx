build_checker item.dx
cp tests/{queue-model,selection-model}.dx tests/wasm/trace.dx tests/wasm/iterators/{host,provider,vector,bad}.dx "$work/"
reject_fixture "4:4: expected 'Item' of 'i/Cursor' to be bool/T, got i32/T" bad.dx std/*.dx
compile_fixture host.dx trace.dx std/*.dx >"$work/host.wasm"
compile_fixture provider.dx item.dx std/*.dx >"$work/provider.wasm"
compile_fixture queue-model.dx std/*.dx >"$work/queue-model.wasm"
compile_fixture selection-model.dx std/*.dx >"$work/selection-model.wasm"
"${engine[@]}" --preload "host=$work/host.wasm" --preload "provider=$work/provider.wasm" \
  --preload "queue-model=$work/queue-model.wasm" --preload "selection-model=$work/selection-model.wasm" "$work/check.wasm"
compile_fixture vector.dx std/*.dx >"$work/vector.wasm"
{ binary_module vector; cat tests/wasm/iterators/vector.wast; } >"$work/vector.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/vector.wast"

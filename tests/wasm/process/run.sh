# The checker installs callbacks after the provider exports its request memory.
cp tests/wasm/process/{host,provider}.dx "$work/"
compile_fixture host.dx >"$work/host.wasm"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
build_checker
"${engine[@]}" --dir "$work::." --preload "dx_process_v1=$work/host.wasm" \
  --preload "provider=$work/provider.wasm" "$work/check.wasm"

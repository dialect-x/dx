build_checker
cp tests/wasm/constants/{tables,segments,library,exceptions}.dx "$work/"
compile_fixture tables.dx >"$work/tables.wasm"
compile_fixture segments.dx library.dx >"$work/segments.wasm"
compile_fixture exceptions.dx >"$work/exceptions.wasm"
wasm-tools validate "$work/exceptions.wasm"
for seed in 43 -1 -2147483648 1073741824 1073741825 -1073741824; do
  printf '(module (global (export "seed") i32 (i32.const %s)))\n' "$seed" >"$work/$seed.wat"
  "${engine[@]}" --preload "input=$work/$seed.wat" --preload m=tests/wasm/constants/host.wat \
    --preload "tables=$work/tables.wasm" --preload "segments=$work/segments.wasm" \
    "$work/check.wasm"
done

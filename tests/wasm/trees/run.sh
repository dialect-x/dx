run_provider counter.dx

# A long cycle stresses queue storage and a complete graph stresses neighbor copies.
cp tests/wasm/trees/walk.dx "$work/"
compile_fixture walk.dx std/*.dx >"$work/walk.wasm"
binary_module walk >"$work/walk.wast" || exit 1
check_heap_i32 walk cycle 2097152 1
check_heap_i32 walk dense 2097152 1

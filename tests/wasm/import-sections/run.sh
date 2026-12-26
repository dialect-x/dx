wasm-tools parse "$work/expanded-imports.wat" -o "$work/expanded.wasm"
wasm-tools parse "tests/wasm/$suite/compact.wat" -o "$work/compact.wasm"
wasm-tools parse "tests/wasm/$suite/group-status.wat" -o "$work/status.wasm"
wasm-tools validate "$work/expanded.wasm"
wasm-tools validate --features compact-imports "$work/compact.wasm"
source "$work/section-driver.sh"

# Give each operation its own heap so retained allocations cannot affect the other check.
compile_fixture small-heap.dx std/*.dx >"$work/small-heap.wasm"
while read -r operation heap; do
  {
    binary_module small-heap
    printf '(assert_return (invoke "%s") (i32.const 8192))\n' "$operation"
  } >"$work/$operation.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O "gc-heap-initial-size=$heap,gc-heap-reservation=$heap,gc-heap-may-move=n" "$work/$operation.wast"
done <<'LIMITS'
expanded 3670016
ranges 1048576
LIMITS

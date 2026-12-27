run_provider counter.dx

# A long cycle stresses queue storage and a complete graph stresses neighbor copies.
cp tests/wasm/trees/walk.dx "$work/"
compile_fixture walk.dx std/*.dx >"$work/walk.wasm"
for scenario in cycle dense; do
  {
    binary_module walk
    echo "(assert_return (invoke \"$scenario\") (i32.const 1))"
  } >"$work/walk-$scenario.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O gc-heap-initial-size=2097152,gc-heap-reservation=2097152,gc-heap-may-move=n "$work/walk-$scenario.wast"
done

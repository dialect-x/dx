build_checker item.dx
cp tests/wasm/iterators/{host,provider,vector,bitset,map,bad}.dx "$work/"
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

# The vector and list fit together but an intermediate array would exceed the fixed heap.
{
  binary_module vector
  echo '(assert_return (invoke "snapshot" (i32.const 131073)) (i32.const 131073))'
} >"$work/snapshot.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
  -O gc-heap-initial-size=3932160,gc-heap-reservation=3932160,gc-heap-may-move=n "$work/snapshot.wast"

# The occupied slots fit once and a second array would exhaust the fixed heap.
for action in visit try-visit; do
  {
    binary_module vector
    echo "(assert_return (invoke \"$action\" (i32.const 196608)) (i32.const 196608))"
  } >"$work/$action.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O gc-heap-initial-size=1048576,gc-heap-reservation=1048576,gc-heap-may-move=n "$work/$action.wast"
done

# The bitset and dense snapshot fit without allocating an option for every member.
compile_fixture bitset.dx std/*.dx >"$work/bitset.wasm"
{
  binary_module bitset
  echo '(assert_return (invoke "dense" (i32.const 131072)) (i32.const 131071))'
} >"$work/bitset.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
  -O gc-heap-initial-size=1048576,gc-heap-reservation=1048576,gc-heap-may-move=n "$work/bitset.wast"

# Give each preview a separate 2 MiB heap without collection.
compile_fixture map.dx std/*.dx >"$work/map.wasm"
for scenario in dense sparse last-bucket; do
  {
    binary_module map
    echo "(assert_return (invoke \"$scenario\") (i32.const 1))"
  } >"$work/map-$scenario.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
    -O gc-heap-initial-size=2097152,gc-heap-reservation=2097152,gc-heap-may-move=n "$work/map-$scenario.wast"
done

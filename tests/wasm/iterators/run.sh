build_checker item.dx
cp tests/wasm/iterators/{host,provider,vector,fold-result,pull,bitset,map,channel,bad}.dx "$work/"
reject_fixture "4:4: expected 'Item' of 'i/Cursor' to be bool/T, got i32/T" bad.dx std/*.dx
compile_fixture host.dx trace.dx std/*.dx >"$work/host.wasm"
compile_fixture provider.dx item.dx std/*.dx >"$work/provider.wasm"
compile_fixture queue-model.dx std/*.dx >"$work/queue-model.wasm"
binary_module queue-model >"$work/queue-model.wast" || exit 1
check_heap_i32 queue-model shared 1048576 1024
compile_fixture selection-model.dx std/*.dx >"$work/selection-model.wasm"
"${engine[@]}" --preload "host=$work/host.wasm" --preload "provider=$work/provider.wasm" \
  --preload "queue-model=$work/queue-model.wasm" --preload "selection-model=$work/selection-model.wasm" "$work/check.wasm"
compile_fixture vector.dx std/*.dx >"$work/vector.wasm"
binary_module vector >"$work/vector.wast" || exit 1
cat "$work/vector.wast" tests/wasm/iterators/vector.wast >"$work/vector-check.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/vector-check.wast"

# The vector and list fit together but an intermediate array would exceed the fixed heap.
check_heap_i32 vector snapshot 3932160 131073 131073

# The occupied slots fit once and a second array would exhaust the fixed heap.
check_heap_i32 vector visit 1048576 196608 196608
check_heap_i32 vector try-visit 1048576 196608 196608

# The input array and pulls fit together if the fold skips intermediate results.
compile_fixture fold-result.dx std/*.dx >"$work/fold-result.wasm"
binary_module fold-result >"$work/fold-result.wast" || exit 1
check_heap_i32 fold-result sum 1048576 40960 40960

# Each result fits with its inputs if a pull carries no new state pair.
compile_fixture pull.dx std/*.dx >"$work/pull.wasm"
binary_module pull >"$work/pull.wast" || exit 1
check_heap_i32 pull pairs 1048576 16384 16384
check_heap_i32 pull rows 1048576 12288 12288
check_heap_i32 pull prefix 1048576 16384 16384

# The exhausted iterator stays live while the second three MiB source is allocated.
{
  cat "$work/pull.wast"
  echo '(assert_return (invoke "released") (i32.const 42))'
} >"$work/pull-released.wast"
run_fixed_heap pull-released 5242880 -C collector=drc

# The bitset and dense snapshot fit without allocating an option for every member.
compile_fixture bitset.dx std/*.dx >"$work/bitset.wasm"
binary_module bitset >"$work/bitset.wast" || exit 1
check_heap_i32 bitset dense 1048576 131071 131072

# Give each preview a separate 2 MiB heap without collection.
compile_fixture map.dx std/*.dx >"$work/map.wasm"
binary_module map >"$work/map.wast" || exit 1
for scenario in dense sparse last-bucket; do
  check_heap_i32 map "$scenario" 2097152 1
done

# Copying all 8,192 buckets each time would exhaust the heap at either position.
check_heap_i32 map sparse-union 2097152 1

# The input array fits, but creating a receive result at every idle slot exhausts this heap.
compile_fixture channel.dx std/*.dx >"$work/channel.wasm"
binary_module channel >"$work/channel.wast" || exit 1
check_heap_i32 channel scan 1048576 42 131072

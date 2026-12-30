# Runs the array fixtures with the selected compiler and shared Wasmtime settings.
build_checker row.dx projection-check.dx
cp tests/wasm/arrays/{small-heap,priority-queue,sort,visit,projection-*,link-*}.dx "$work/"
compile_fixture small-heap.dx std/*.dx >"$work/small-heap.wasm"
wasm-tools print "$work/small-heap.wasm" >"$work/small-heap.wat"
# The fixed heap fits the vector and its output but not a second copy of the input.
binary_module small-heap >"$work/small-heap.wast" || exit 1
check_heap_i32 small-heap map-vector 5242880 42
{
  echo '(assert_return (invoke "generate" (i32.const 0)) (i32.const 0))'
  echo '(assert_return (invoke "generate" (i32.const 1)) (i32.const 1))'
  echo '(assert_return (invoke "generate" (i32.const 2147483647)) (i32.const 42))'
  echo '(assert_trap (invoke "generate" (i32.const -1)) "unreachable")'
  echo '(assert_return (invoke "convert") (i32.const 42))'
  echo '(assert_return (invoke "sparse") (i32.const 42))'
  echo '(assert_return (invoke "sort") (i32.const 42))'
} >>"$work/small-heap.wast"
# Five MiB fits the input but leaves too little space for the full mapped output.
# The same limit rules out a full scratch copy during sorting.
run_fixed_heap small-heap 5242880

# A five MiB heap fits just one of the two three MiB items.
compile_fixture priority-queue.dx std/*.dx >"$work/priority-queue.wasm"
{
  binary_module priority-queue
  echo '(assert_return (invoke "reuse") (i32.const 42))'
} >"$work/priority-queue.wast"
run_fixed_heap priority-queue 5242880 -C collector=drc

compile_fixture sort.dx row.dx std/*.dx >"$work/sort.wasm"
compile_fixture visit.dx std/*.dx >"$work/visit.wasm"
{
  binary_module visit
  echo '(register "test")'
  binary_module sort
} >"$work/sort.wast"
# The ordered input fits in 2.5 MiB without a merge buffer.
check_heap_i32 sort ordered 2621440 42
# The same heap fits a two MiB input and one small reusable buffer.
check_heap_i32 sort partial 2621440 42
for name in prefix bare ignored suffix wrap access move; do
  compile_fixture "projection-$name.dx" >"$work/projection-$name.wasm"
done
cmp "$work/projection-bare.wasm" "$work/projection-ignored.wasm"
for name in prefix bare; do
  wasm-tools print "$work/projection-$name.wasm" >"$work/projection-$name.wat"
done
compile_fixture projection-client.dx projection-handler.dx >"$work/projection-client.wasm"
compile_fixture projection-bounds.dx std/*.dx >"$work/projection-bounds.wasm"
modules=(--preload "test=$work/visit.wasm" --preload "sort=$work/sort.wasm")
for name in projection-{suffix,wrap,client,bounds}; do
  modules+=(--preload "$name=$work/$name.wasm")
done
"${engine[@]}" --dir "$work::." "${modules[@]}" "$work/check.wasm"

build_driver arrays/matrix
"${engine[@]}" --dir "$work::." "$work/matrix.wasm" >"$work/matrix.wast"
compile_fixture matrix-producer.dx >"$work/matrix-producer.wasm"
compile_fixture matrix-consumer.dx >"$work/matrix-consumer.wasm"
for name in provider client check bad-step bad-flag bad-null bad-slot; do
  compile_fixture "link-$name.dx" link-type.dx std/*.dx >"$work/link-$name.wasm"
done

# Keep the same instances across traps and relink the client after each incompatible change.
{
  cat "$work/sort.wast"
  cat tests/wasm/arrays/pack.wast
  for name in projection-access projection-move; do
    binary_module "$name"
    cat "tests/wasm/arrays/$name.wast"
  done
  binary_module matrix-producer '$producer'
  echo '(register "producer")'
  binary_module matrix-consumer
  cat "$work/matrix.wast"
  binary_module link-provider '$provider'
  echo '(register "provider" $provider) (register "pair" $provider) (register "slot" $provider)'
  binary_module link-client
  echo '(register "client")'
  binary_module link-check
  cat tests/wasm/arrays/link-check.wast
  for name in step flag null slot; do
    binary_module "link-bad-$name"
    if [[ $name == slot ]]; then
      echo '(register "pair" $provider) (register "slot")'
    else
      echo '(register "pair")'
    fi
    echo '(assert_unlinkable'
    binary_module link-client
    echo '"incompatible import type")'
  done
} >"$work/arrays.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/arrays.wast"

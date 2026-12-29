build_checker
cp tests/wasm/utf8/{provider,exchange}.dx "$work/"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture exchange.dx std/*.dx >"$work/exchange.wasm"
"${engine[@]}" --preload "provider=$work/provider.wasm" "$work/check.wasm"
# Reverse the same two instances to expose state left behind by the first direction.
exchange() {
  echo "(register \"writer\" $1) (register \"reader\" $2)"
  binary_module exchange
  for name in samples cursors invalid-text invalid-bytes; do
    echo "(assert_return (invoke \"$name\") (i32.const 1))"
  done
  echo '(assert_return (invoke "first") (i32.const 65))'
  echo '(assert_trap (invoke "malformed") "unreachable")'
  for ((start=0; start<1114112; start+=8192)); do
    echo "(assert_return (invoke \"page\" (i32.const $start)) (i32.const 1))"
  done
}
{
  binary_module provider '$a'
  binary_module provider '$b'
  exchange '$a' '$b'
  exchange '$b' '$a'
} >"$work/exchange.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -O gc-heap-initial-size=134217728 "$work/exchange.wast"

# Check dense escapes and a single late escape in separate four MiB heaps.
binary_module provider >"$work/provider.wast" || exit 1
check_heap_i32 provider reserved-component 4194304 1
check_heap_i32 provider trailing-escape 4194304 1

# Repeated encodes into the same buffer share one four MiB allocation budget.
check_heap_i32 provider reuse 4194304 1

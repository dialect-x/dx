build_checker distance.dx number.dx
cp tests/wasm/text/{provider,trie,decimal}.dx "$work/"
modules=()
for name in provider trie decimal; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
python3 tests/decimal-reference.py | "${engine[@]}" "${modules[@]}" "$work/check.wasm"
binary_module provider >"$work/provider.wast" || exit 1
cat "$work/provider.wast" tests/wasm/text/traps.wast >"$work/text.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/text.wast"

# Runs each of these checks with collection enabled in a fresh four MiB heap.
check_bounded_text() {
  {
    cat "$work/${3:-provider}.wast" || exit 1
    printf '(assert_return (invoke "%s") (i32.const %s))\n' "$1" "$2"
  } >"$work/$1.wast" || exit 1
  run_fixed_heap "$1" 4194304
}
check_bounded_text wide-last 1
check_bounded_text shared-distance 1
check_heap_i32 provider dense-replacement 1048576 262144
check_heap_i32 provider same-width-replacement 4194304 1
check_heap_i32 provider dense-reindent 1310720 262144
check_bounded_text long-glob 1
check_bounded_text deep-literal-glob 1
binary_module trie >"$work/trie.wast" || exit 1
check_bounded_text release-labels 1 trie
check_bounded_text release-prefix-labels 1 trie

# Fixed heaps rule out copying each gap, including when only the last one exceeds the limit.
cp tests/wasm/text/selector.dx "$work/"
compile_fixture selector.dx std/*.dx >"$work/selector.wasm"
binary_module selector >"$work/selector.wast" || exit 1
check_heap_i32 selector gaps 4194304 1
check_heap_i32 selector late 2097152 1
check_heap_i32 selector ranges 6291456 1
check_heap_i32 selector pairs 4194304 1
check_heap_i32 selector rejected-pairs 3145728 1

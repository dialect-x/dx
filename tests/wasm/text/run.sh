build_checker distance.dx number.dx
cp tests/wasm/text/{provider,trie,decimal}.dx "$work/"
modules=()
for name in provider trie decimal; do
  compile_fixture "$name.dx" std/*.dx >"$work/$name.wasm"
  modules+=(--preload "$name=$work/$name.wasm")
done
python3 tests/decimal-reference.py | "${engine[@]}" "${modules[@]}" "$work/check.wasm"
{ binary_module provider; cat tests/wasm/text/traps.wast; } >"$work/text.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/text.wast"

# Give each allocation check a fresh four MiB heap.
check_bounded_text() {
  {
    binary_module provider
    printf '(assert_return (invoke "%s") (i32.const %s))\n' "$1" "$2"
  } >"$work/$1.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y \
    -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-may-move=n "$work/$1.wast"
}
check_bounded_text shared-distance 1
check_bounded_text dense-replacement 262144
check_bounded_text dense-reindent 262144
check_bounded_text long-glob 1

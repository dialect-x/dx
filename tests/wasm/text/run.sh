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

# Fit the input, match offsets and result without allocating a string for every empty field.
{
  binary_module provider
  echo '(assert_return (invoke "dense-replacement") (i32.const 262144))'
} >"$work/replacement.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y \
  -O gc-heap-initial-size=4194304,gc-heap-reservation=4194304,gc-heap-may-move=n "$work/replacement.wast"

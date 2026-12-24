cp tests/wasm/literal-arrays/reads.dx "$work/"
if [[ $group == literal-array-command ]]; then
  {
    for name in pick packed bounds invalid trapped call length singleton invalid-singleton overwritten \
      check from-array from-bytes repeat-array repeat-bytes checked at picks length-order writes discarded; do
      printf '(export "%s" %s)\n' "$name" "$name"
    done
    echo '(fn main [] unit/T ())'
  } >>"$work/reads.dx"
fi
compile_literal reads
{
  binary_module trace
  echo '(register "host")'
  binary_module reads
  cat tests/wasm/literal-arrays/reads.wast
} >"$work/reads.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/reads.wast"

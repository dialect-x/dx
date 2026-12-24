mkdir -p "$work/pkg"
cp tests/wasm/passive-elements/typed-callbacks.dx "$work/pkg/callbacks.dx"
cp tests/wasm/passive-elements/{typed,typed-check}.dx "$work/"
if [[ $group == elements-command ]]; then
  {
    for name in build choices invoke read patch erased early discard widen; do
      printf '(export "%s" %s)\n' "$name" "$name"
    done
    echo '(fn main [] unit/T ())'
  } >>"$work/typed.dx"
fi
compile_provider typed pkg/callbacks.dx
compile_fixture typed-check.dx >"$work/typed-check.wasm"
{
  binary_module typed '$typed'
  echo '(register "typed")'
  binary_module typed-check '$client'
  cat tests/wasm/passive-elements/typed.wast
} >"$work/typed.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/typed.wast"

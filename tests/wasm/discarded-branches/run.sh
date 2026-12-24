build_trace
cp tests/wasm/discarded-branches/{gated,selection,updates,ordered}.dx "$work/"
echo '(export "select" decide)' >>"$work/selection.dx"
if [[ $group != "$suite" ]]; then echo '(fn main [] unit/T ())' >>"$work/selection.dx"; fi
compile_provider selection
build_driver discarded-branches/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
build_driver discarded-branches/effects module
export_provider gated gated
export_provider division gated
export_provider updates run
export_provider ordered execute
mixed=(mixed sequence bindings operand branch)
programs=("${mixed[@]}" direct empty pure gated division updates ordered)
if [[ $kind == --adapter ]]; then
  for name in "${programs[@]}"; do compile_provider "$name"; done
else
  compile_batch "${programs[@]}"
fi
if [[ $group != "$suite" ]]; then
  for name in "${mixed[@]}"; do cmp "$work/direct.wasm" "$work/$name.wasm"; done
  cmp "$work/empty.wasm" "$work/pure.wasm"
  cmp "$work/gated.wasm" "$work/division.wasm"
fi
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module effects '$effects'
  for name in direct "${mixed[@]}" pure; do
    binary_module "$name"
    if [[ $group == "$suite" ]]; then echo '(assert_return (invoke "main") (i32.const 0))'
    else echo '(assert_return (invoke "_start"))'; fi
    if [[ $name != pure ]]; then echo '(assert_return (invoke $effects "once") (i32.const 1))'; fi
  done
  for name in gated selection updates ordered; do binary_module "$name" "\$$name"; done
  cat tests/wasm/discarded-branches/calls.wast
} >"$work/discarded-branches.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/discarded-branches.wast"

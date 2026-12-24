build_driver "$suite/reads"
"${engine[@]}" --dir "$work::." "$work/reads.wasm"
cp tests/wasm/aggregates/reads-{effects,point}.dx "$work/"
for name in direct positional named; do export_provider "reads-$name" read; done
export_provider reads-effects probe run
export_provider reads-point positional ordered copied trapped early packed same
reads_cases=(reads-direct reads-positional reads-named reads-effects reads-point)
if [[ $group != "$suite" ]]; then reads_cases+=(reads-empty reads-unused); fi
if [[ $kind == --adapter ]]; then
  for entry in "${reads_cases[@]}"; do compile_provider "$entry"; done
else
  compile_batch "${reads_cases[@]}"
fi
cmp "$work/reads-positional.wasm" "$work/reads-direct.wasm"
cmp "$work/reads-named.wasm" "$work/reads-direct.wasm"
if [[ $group != "$suite" ]]; then cmp "$work/reads-empty.wasm" "$work/reads-unused.wasm"; fi
build_driver "$suite/reads-trace" module
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module reads-trace '$checks'
  for name in positional named effects point; do binary_module "reads-$name" "\$$name"; done
  cat tests/wasm/aggregates/reads.wast
  if [[ $group != "$suite" ]]; then
    binary_module reads-unused
    echo '(assert_return (invoke "_start"))'
  fi
} >"$work/reads.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/reads.wast"

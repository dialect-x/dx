fixture=tests/wasm/match-results
build_trace
cp "$fixture"/{choose,guarded,check}.dx "$work/"
pair=(std/{pair,equal,hash,order,bool}.dx)
for name in choose guarded; do
  if [[ $group == "$suite" ]]; then echo '(module/exports explicit)' >>"$work/$name.dx"; fi
  compile_provider "$name" "${pair[@]}"
done
compile_fixture check.dx "${pair[@]}" >"$work/check.wasm"
wasm-tools print "$work/choose.wasm" >"$work/choose.wat"
if grep -E '\(struct\b|struct\.(new|get)' "$work/choose.wat"; then exit 1; fi
grep -Fq br_table "$work/choose.wat"
build_driver match-results/hints
"${engine[@]}" --dir "$work::." "$work/hints.wasm"
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module choose '$choices'
  echo '(register "choices" $choices)'
  binary_module guarded '$guarded'
  echo '(register "guarded" $guarded)'
  binary_module check '$checks'
  cat "$fixture/check.wast"
} >"$work/results.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/results.wast"

fixture=tests/wasm/fresh-results
build_trace
cp "$fixture"/{supply,ordinary,check}.dx "$work/"
pair=(std/{pair,equal,hash,order,bool}.dx)
for name in supply ordinary; do
  if [[ $group == "$suite" ]]; then echo '(module/exports explicit)' >>"$work/$name.dx"; fi
  compile_provider "$name" "${pair[@]}"
done
compile_fixture check.dx "${pair[@]}" >"$work/check.wasm"
build_driver fresh-results/inspect
"${engine[@]}" --dir "$work::." "$work/inspect.wasm"
wasm-tools print "$work/supply.wasm" >"$work/supply.wat"
if grep -E 'struct\.(new|get)' "$work/supply.wat"; then exit 1; fi
grep -Fq return_call_indirect "$work/supply.wat"
grep -Fq return_call_ref "$work/supply.wat"
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module supply '$supply'
  binary_module ordinary '$ordinary'
  echo '(register "ordinary" $ordinary)'
  binary_module check '$checks'
  cat "$fixture/check.wast"
} >"$work/results.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/results.wast"

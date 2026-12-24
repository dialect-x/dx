programs=(direct generic optional captured applied)
for name in provider "${programs[@]}"; do cp "tests/wasm/result-inference/$name.dx" "$work/"; done
export_provider provider selected ignored
dependencies=(std/{pair,option,result,equal,hash,order,bool}.dx)
compile_provider provider "${dependencies[@]}"
build_driver result-inference/check
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group" "${programs[@]}"
{
  if [[ $group != results-command ]]; then
    echo '(module (func (export "dead") (result i32 i32) unreachable)) (register "missing")'
  fi
  cat tests/wasm/result-inference/host.wast
  binary_module provider '$results'
  cat tests/wasm/result-inference/results.wast
} >"$work/results.wast"
cases=()
for name in "${programs[@]}"; do
  for variant in "$name" "$name-explicit"; do
    export_provider "$variant" answer
    cases+=("$variant")
  done
done
if [[ $kind == --adapter ]]; then
  for variant in "${cases[@]}"; do compile_provider "$variant" "${dependencies[@]}"; done
else
  compile_batch "${cases[@]}"
fi
for name in "${programs[@]}"; do
  cmp "$work/$name.wasm" "$work/$name-explicit.wasm"
  {
    binary_module "$name"
    echo '(assert_return (invoke "answer") (i32.const 42))'
  } >>"$work/results.wast"
done
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/results.wast"

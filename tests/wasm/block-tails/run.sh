cp tests/wasm/block-tails/provider.dx "$work/"
echo '(export/fn bad [] i32/T (block :out i32/T (leave :out false)))' >"$work/bad.dx"
if [[ $group == "$suite" ]]; then
  # Keep the native result exports in the plain module.
  printf '\n(module/exports explicit)\n' >>"$work/provider.dx"
fi
compile_provider provider std/{pair,equal,hash,order,bool}.dx
wasm-tools validate "$work/provider.wasm"
build_driver block-tails/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
{
  binary_module provider
  cat tests/wasm/block-tails/results.wast
} >"$work/results.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/results.wast"

if [[ $kind == --compiler ]]; then
  status=0
  ./dx check --compiler "$selected" "$work/bad.dx" >"$work/bad.out" 2>"$work/bad.err" || status=$?
  if [[ $status != 1 ]] || ! grep -Fxq "$work/bad.dx:1:55: leave :out expects i32/T, got bool/T" "$work/bad.err"; then
    cat "$work/bad.err" >&2
    echo 'Expected the block leave type diagnostic at bad.dx:1:55' >&2
    exit 1
  fi
else
  reject_fixture 'bad\.dx:1:55: leave :out expects i32/T, got bool/T$' bad.dx
fi

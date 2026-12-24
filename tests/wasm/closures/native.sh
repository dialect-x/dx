build_driver closures/native
"${engine[@]}" --dir "$work::." "$work/native.wasm"
for entry in native-direct native-immediate native-bound; do export_provider "$entry" answer; done
for entry in native-inferred native-explicit; do export_provider "$entry" invoke address; done
native_cases=(native-direct native-immediate native-bound native-inferred native-explicit native-escaped)
# Only commands can leave a public address unexported while keeping its target live.
if [[ $group != "$suite" ]]; then
  native_cases+=(native-live native-dead)
  for entry in native-live native-dead native-escaped; do
    echo '(fn main [] unit/T (do (live true) ()))' >>"$work/$entry.dx"
  done
  echo '(export "address" address)' >>"$work/native-escaped.dx"
fi
if [[ $kind == --adapter ]]; then
  for entry in "${native_cases[@]}"; do compile_provider "$entry"; done
else
  compile_batch "${native_cases[@]}"
fi
cmp "$work/native-direct.wasm" "$work/native-immediate.wasm"
cmp "$work/native-immediate.wasm" "$work/native-bound.wasm"
cmp "$work/native-inferred.wasm" "$work/native-explicit.wasm"
if [[ $group != "$suite" ]]; then cmp "$work/native-live.wasm" "$work/native-dead.wasm"; fi
{
  binary_module native-immediate '$immediate'
  binary_module native-bound '$bound'
  binary_module native-inferred '$inferred'
  binary_module native-escaped '$escaped'
  cat tests/wasm/closures/native.wast
} >"$work/native.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/native.wast"

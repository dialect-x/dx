cp tests/wasm/bindings/{provider,consumer,binding}.dx "$work/"
if [[ $group == "$suite" ]]; then
  for name in provider consumer; do echo '(module/exports explicit)' >>"$work/$name.dx"; done
fi
compile_provider provider
compile_provider consumer binding.dx
build_driver bindings/inspect
"${engine[@]}" --dir "$work::." "$work/inspect.wasm"
cp tests/wasm/bindings/check.dx "$work/"
compile_fixture check.dx >"$work/check.wasm"
{
  binary_module provider '$provider'
  echo '(register "env" $provider)'
  cat tests/wasm/bindings/reader.wast
  binary_module consumer '$consumer'
  echo '(register "client" $consumer)'
  binary_module check '$checks'
  cat tests/wasm/bindings/check.wast
  for field in problem slots; do
    echo '(register "env" $provider)'
    if [[ $field == problem ]]; then
      echo '(module (import "env" "unused" (tag $unused)) (export "problem" (tag $unused)))'
    else
      echo '(module (import "env" "spare" (table $spare 1 funcref)) (export "slots" (table $spare)))'
    fi
    echo '(register "env") (assert_unlinkable'
    binary_module consumer
    printf '"incompatible import type for `env::%s`")\n' "$field"
  done
} >"$work/bindings.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/bindings.wast"

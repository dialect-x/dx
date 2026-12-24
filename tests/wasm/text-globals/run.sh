cp tests/wasm/text-globals/{provider,consumer}.dx "$work/"
if [[ $group == "$suite" ]]; then
  for name in provider consumer; do
    echo '(module/exports explicit) (export "_start" main)' >>"$work/$name.dx"
  done
fi
compile_provider provider
compile_provider consumer
build_driver text-globals/check module
{
  binary_module provider '$provider'
  echo '(register "env" $provider)'
  binary_module consumer '$consumer'
  echo '(register "client" $consumer)'
  binary_module check '$checks'
  cat tests/wasm/text-globals/check.wast
} >"$work/text.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/text.wast"

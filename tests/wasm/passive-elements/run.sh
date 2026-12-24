mkdir "$work/app"
cp tests/wasm/passive-elements/hooks.dx "$work/app/"
cp tests/wasm/passive-elements/{provider,check}.dx "$work/"
if [[ $group == elements-command ]]; then
  {
    for name in make read patch drop install local stop; do printf '(export "%s" %s)\n' "$name" "$name"; done
    echo '(fn main [] unit/T ())'
  } >>"$work/provider.dx"
fi
compile_provider provider app/hooks.dx
compile_fixture check.dx >"$work/client.wasm"
{
  binary_module provider 'definition $source'
  binary_module client 'definition $client'
  cat tests/wasm/passive-elements/check.wast
} >"$work/shared.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/shared.wast"

source tests/wasm/passive-elements/typed.sh

build_driver passive-elements/many
"${engine[@]}" "$work/many.wasm" "$group" >"$work/tables.dx"
compile_provider tables
build_driver passive-elements/inspect
"${engine[@]}" --dir "$work::." "$work/inspect.wasm"
cp tests/wasm/passive-elements/many-check.dx "$work/"
compile_fixture many-check.dx >"$work/many-check.wasm"
{
  binary_module tables '$tables'
  echo '(register "many")'
  binary_module many-check
  echo '(assert_return (invoke "run") (i32.const 7))'
  echo '(assert_return (invoke $tables "install-many") (i32.const 0))'
  echo '(assert_return (invoke "run") (i32.const 42))'
} >"$work/many.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/many.wast"

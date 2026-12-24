fixture=tests/wasm/export-interface
mv "$work/command.dx" "$work/main.dx"
if [[ $group == "$suite" ]]; then echo '(module/exports explicit)' >>"$work/main.dx"; fi
compile_provider main helper.dx std/{pair,equal,hash,order,bool}.dx
build_driver export-interface/inspect
"${engine[@]}" --dir "$work::." "$work/inspect.wasm" "$group"
build_trace
cp "$fixture/check.dx" "$work/"
compile_fixture check.dx >"$work/check.wasm"
{
  binary_module trace '$trace'
  echo '(register "trace" $trace)'
  cat "$fixture/host.wast"
  binary_module main '$client'
  echo '(register "client" $client)'
  binary_module check '$checks'
  cat "$fixture/state.wast"
  if [[ $group == "$suite" ]]; then
    echo '(assert_return (invoke $client "manually") (i32.const 0))'
  else
    echo '(assert_return (invoke $client "_start"))'
  fi
  cat "$fixture/results.wast"
} >"$work/interface.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/interface.wast"

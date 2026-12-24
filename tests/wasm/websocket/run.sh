# Instantiate the provider first so any unexpected host import fails to link.
cp tests/wasm/websocket/*.dx "$work/"
compile_fixture provider.dx std/*.dx >"$work/provider.wasm"
compile_fixture check.dx api.dx helper.dx frame.dx message.dx close.dx std/*.dx >"$work/check.wasm"
{
  binary_module provider
  echo '(register "provider")'
  binary_module check
  for group in headers masks messages chunks payloads transitions; do
    echo "(assert_return (invoke \"$group\") (i32.const 1))"
  done
} >"$work/websocket.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/websocket.wast"

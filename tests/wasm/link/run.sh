# Compare module import retention with command tree shaking.
cp tests/wasm/link/*.dx "$work/"
for name in order operand; do
  if [[ $group == order ]]; then
    "${engine[@]}" --dir "$work::." "$selected" --entry "$name.dx" build >"$work/$name.wasm"
  else
    compile_fixture "$name.dx" >"$work/$name.wasm"
  fi
done
if [[ $group == link ]]; then
  compile_fixture dependencies.dx common.dx left.dx right.dx std/*.dx >"$work/dependencies.wasm"
fi
compile_fixture host.dx std/*.dx >"$work/host.wasm"
compile_fixture events.dx >"$work/events.wasm"
if [[ $group == order ]]; then build_driver link/check; else build_checker; fi
"${engine[@]}" --dir "$work::." "$work/check.wasm" "$group" >"$work/distinct.wasm"
{
  cat tests/wasm/link/host.wast
  binary_module order
  echo '(assert_return (invoke "run") (i32.const 11))'
  binary_module distinct
  echo '(assert_return (invoke "first") (i32.const 1))'
  echo '(assert_return (invoke "second") (i32.const 2))'
  echo '(assert_return (invoke "run") (i32.const 12))'
  binary_module host
  echo '(register "trace")'
  cat tests/wasm/link/flag.wast
  binary_module operand
  echo '(register "operand")'
  cat tests/wasm/link/raw.wast
  binary_module events
  echo '(assert_return (invoke "verify") (i32.const 1))'
} >"$work/order.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/order.wast"

# Isolate each family of related modules while sharing the adapter client.
if [[ $group == link ]]; then
  for family in bridge cast result; do
    (
      mkdir "$work/$family"
      if [[ $kind == --adapter ]]; then cp "$work/adapter.wasm" "$work/$family/"; fi
      work="$work/$family"
      source "tests/wasm/link/$family/run.sh"
    )
  done
fi

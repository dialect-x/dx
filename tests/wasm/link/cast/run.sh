cp tests/wasm/link/cast/*.dx "$work/"
for name in provider consumer host check; do
  compile_fixture "$name.dx" shape.dx std/*.dx >"$work/$name.wasm"
done
for name in integer cycle reversed wrong-cycle task step wrong-task; do
  compile_fixture "$name.dx" >"$work/$name.wasm"
done
build_driver link/cast/inspect
"${engine[@]}" --dir "$work::." "$work/inspect.wasm"
{
  binary_module provider
  echo '(register "p")'
  binary_module host
  echo '(register "host")'
  binary_module consumer
  echo '(register "consumer")'
  echo '(assert_return (invoke "split" (i32.const -7)) (i32.const -7) (i64.const -7))'
  echo '(assert_return (invoke "bits") (i32.const 1) (i32.const 42))'
  binary_module check
  echo '(assert_return (invoke "references") (i32.const 1))'
  echo '(assert_return (invoke "nested") (i32.const 1))'
  echo '(assert_trap (invoke "wrong") "cast failure")'
  cat tests/wasm/link/cast/{tagged,integer}.wast
  while read -r seed initial forwarded; do
    echo "(module
      (import \"integer\" \"maybe\" (func (param (ref i31)) (result i31ref)))
      (import \"integer\" \"present\" (func (param i31ref) (result (ref i31))))
      (export \"maybe\" (func 0)) (export \"present\" (func 1))
      (global (export \"seed\") i32 (i32.const $seed)))"
    echo '(register "host")'
    binary_module integer
    echo "(assert_return (invoke \"initial\") (i32.const $initial))"
    echo "(assert_return (invoke \"read\") (i32.const $initial))"
    echo '(assert_return (invoke "empty") (i32.const 1))'
    echo "(assert_return (invoke \"forward\") (i32.const $forwarded))"
  done <<'CASES'
41 42 42
1073741823 -1073741824 -1073741824
2147483647 0 7
CASES
  binary_module cycle
  echo '(register "p")'
  binary_module reversed
  echo '(assert_return (invoke "run" (i32.const 53)) (i32.const 53))'
  echo '(assert_unlinkable'
  binary_module wrong-cycle
  echo '"incompatible import type")'
  binary_module task
  echo '(register "p")'
  binary_module step
  echo '(assert_return (invoke "run" (i32.const 40)) (i32.const 42))'
  echo '(assert_unlinkable'
  binary_module wrong-task
  echo '"incompatible import type")'
} >"$work/cast.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/cast.wast"

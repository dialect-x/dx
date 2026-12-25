for name in empty-start short-start extra-start missing-start result-start; do
  reject_recovery "$name" read
  echo 'invalid Wasm start function at byte 35' | cmp - "$work/$name.err"
done

wasm-tools parse - -o "$work/host-start.wasm" <<'WAT'
(module
  (func $boot (import "env" "boot")) (start $boot)
  (func (export "read") (result i32) i32.const 42))
WAT
recover_module host-start host-start-rebuilt read
recover_module trap-start trap-start-rebuilt read
{
  for module in host-start host-start-rebuilt; do
    # The host traps on its second call after recording the effect.
    cat <<'WAST'
(module $env
  (global $calls (mut i32) i32.const 0)
  (func (export "calls") (result i32) global.get $calls)
  (func (export "boot")
    global.get $calls i32.const 1 i32.add global.set $calls
    i32.const 1 i32.const 2 global.get $calls i32.sub i32.div_s drop))
(register "env")
WAST
    binary_module "$module"
    echo '(assert_return (invoke "read") (i32.const 42))'
    echo '(assert_return (invoke $env "calls") (i32.const 1))'
    echo '(assert_trap'
    binary_module "$module"
    echo '"integer divide by zero")'
    echo '(assert_return (invoke $env "calls") (i32.const 2))'
  done
  for module in trap-start trap-start-rebuilt; do
    echo '(assert_trap'
    binary_module "$module"
    echo '"unreachable")'
  done
} >"$work/start.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/start.wast"

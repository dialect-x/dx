wasm-tools parse - -o "$work/wide-block.wasm" <<'WAT'
(module
  (func (export "digits") (param i32) (result i32)
    (local $last i32) (local $middle i64)
    block (result i32 i64 i32)
      i32.const 1 i64.const 2 i32.const 3 local.get 0 br_if 0
      drop drop drop i32.const 4 i64.const 5 i32.const 6
    end
    local.set $last local.set $middle
    i32.const 100 i32.mul local.get $middle i32.wrap_i64 i32.const 10 i32.mul
    i32.add local.get $last i32.add))
WAT
recover wide-block wide-block-rebuilt
for module in wide-block wide-block-rebuilt; do
  {
    binary_module "$module"
    echo '(assert_return (invoke "digits" (i32.const 1)) (i32.const 123))'
    echo '(assert_return (invoke "digits" (i32.const 0)) (i32.const 456))'
  } >>"$work/check.wast"
done

(module
  (type $step (func (param i32) (result i32)))
  (type $list (array (ref $step)))
  (import "subject" "alias" (global $alias (ref $list)))
  (import "env" "set" (func $set (param i32)))
  (func (export "call") (param i32 i32 i32) (result i32)
    local.get 2 call $set
    local.get 1 global.get $alias local.get 0 array.get $list call_ref $step
    i32.const 1 call $set))
(assert_return (invoke "call" (i32.const 0) (i32.const 39) (i32.const 1)) (i32.const 42))
(assert_return (invoke "call" (i32.const 1) (i32.const 20) (i32.const 7)) (i32.const 29))

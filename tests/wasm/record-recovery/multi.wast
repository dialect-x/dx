(register "pair")
(module
  (type $leaf (struct (field i32)))
  (import "pair" "run" (func $run (result (ref $leaf) i32)))
  (import "lib" "value" (func $value (param (ref $leaf)) (result i32)))
  (func (export "check") (result i32 i32) (local $tag i32)
    call $run local.set $tag call $value local.get $tag))
(assert_return (invoke "check") (i32.const 42) (i32.const -1))

(register "subject")
;; The inventory check rules out other functions of either signature.
(module
  (type $value (func))
  (type $run (func (param funcref) (result funcref funcref)))
  (import "subject" "value" (func $value (type $value)))
  (import "subject" "run" (func $run (type $run)))
  (elem declare func $value $run)
  (func $pair (param funcref) (result i32 i32 i32 i32) (local $second funcref)
    local.get 0 call $run local.set $second
    ref.test (ref $value)
    local.get $second ref.is_null
    local.get $second ref.test (ref $value)
    local.get $second ref.test (ref $run))
  (func (export "null") (result i32 i32 i32 i32) ref.null func call $pair)
  (func (export "value") (result i32 i32 i32 i32) ref.func $value call $pair)
  (func (export "run") (result i32 i32 i32 i32) ref.func $run call $pair))
(assert_return (invoke "null") (i32.const 1) (i32.const 1) (i32.const 0) (i32.const 0))
(assert_return (invoke "value") (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 0))
(assert_return (invoke "run") (i32.const 1) (i32.const 0) (i32.const 0) (i32.const 1))

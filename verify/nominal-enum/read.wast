(module
  (rec (type $optional (func (param eqref) (result i32))) (type (func (param i32 i64))))
  (import "values" "value" (func $value (param i32) (result (ref eq))))
  (import "client" "read" (func $read (param (ref eq)) (result i32)))
  (import "client" "optional" (func $accepts (type $optional)))
  (func (export "read") (param i32) (result i32) (call $read (call $value (local.get 0))))
  (func (export "null") (result i32) (call $accepts (ref.null eq))))
(assert_return (invoke "null") (i32.const 1))

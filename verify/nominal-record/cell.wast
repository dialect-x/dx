(module
  (rec (type $check (func (param anyref) (result i32))) (type (func (param i32 i64))))
  (import "erased" "value" (func $value (result (ref eq))))
  (import "cell" "accepts" (func $accepts (type $check)))
  (import "cell" "cast" (func $cast (param (ref any)) (result i32)))
  (func (export "accepts") (result i32) (call $accepts (call $value)))
  (func (export "null") (result i32) (call $accepts (ref.null any)))
  (func (export "cast") (result i32) (call $cast (call $value))))
(assert_return (invoke "null") (i32.const 0))

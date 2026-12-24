(module
  (rec (type $check (func (param (ref eq)) (result i32))) (type (func (param i32 i64))))
  (import "values" "value" (func $value (param i32) (result (ref eq))))
  (import "client" "accepts" (func $accepts (type $check)))
  (func (export "accepts") (result i32) (call $accepts (call $value (i32.const 0))))
  (func (export "fresh") (result i32)
    (i32.eqz (ref.eq (call $value (i32.const 0)) (call $value (i32.const 0))))))

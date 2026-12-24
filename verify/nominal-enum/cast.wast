(module
  (import "values" "value" (func $value (param i32) (result (ref eq))))
  (import "client" "narrow" (func $narrow (param (ref eq)) (result (ref eq))))
  (func (export "identity") (param i32) (result i32) (local $v (ref eq))
    (local.set $v (call $value (local.get 0)))
    (ref.eq (local.get $v) (call $narrow (local.get $v)))))

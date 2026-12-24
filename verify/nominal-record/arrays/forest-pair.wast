(module
  (rec (type $check (func (param (ref eq)) (result i32))) (type (func (param i32 i64))))
  (import "values" "value" (func $value (result (ref eq))))
  (import "client" "matches" (func $matches (type $check)))
  (import "client" "cast" (func $cast (param (ref eq)) (result (ref eq))))
  (func (export "matches") (result i32) (call $matches (call $value)))
  (func (export "identity") (result i32) (local $xs (ref eq))
    (local.set $xs (call $value))
    (ref.eq (local.get $xs) (call $cast (local.get $xs)))))

;; The driver supplies the actual and expected array types independently of the compiler.
(module
  @actual@
  @expected@
  (rec (type $check (func (param (ref eq)) (result i32))) (type (func (param i32 i64))))
  (import "p" "make" (func $make (result (ref $actual))))
  (import "observer" "check" (func $matches (type $check)))
  (import "observer" "cast" (func $cast (param (ref eq)) (result (ref $expected))))
  (global $item (mut (ref null $actual)) (ref.null $actual))
  (func $init (global.set $item (call $make)))
  (start $init)
  (func $value (result (ref $actual)) (ref.as_non_null (global.get $item)))
  (func (export "matches") (result i32) (call $matches (call $value)))
  (func (export "identity") (result i32) (ref.eq (call $value) (call $cast (call $value)))))

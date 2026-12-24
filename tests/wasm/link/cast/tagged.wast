;; The recursive group distinguishes boolean and unit parameters from two integers.
(module
  (rec
    (type $direct (func (param i32 i32) (result i32)))
    (type (func (param i64 f32 i32))))
  (import "p" "direct" (func $f (type $direct)))
  (import "p" "factory" (func $factory (result (ref $direct))))
  (import "p" "integer" (func $integer (param i32 i32) (result i32)))
  (import "consumer" "kind" (func $kind (param funcref) (result i32)))
  (elem declare func $f $integer)
  (func (export "direct") (result i32) ref.func $f call $kind)
  (func (export "integer") (result i32) ref.func $integer call $kind)
  (func (export "factory") (result i32) call $factory call $kind)
  (func (export "raw") (result i32) i32.const -2 i32.const 17 call $factory call_ref $direct))
(assert_return (invoke "direct") (i32.const 5))
(assert_return (invoke "integer") (i32.const 6))
(assert_return (invoke "factory") (i32.const 5))
(assert_return (invoke "raw") (i32.const 42))

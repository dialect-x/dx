;; The consumer returns the same array type as the factory after a nullable echo and a write.
(module
  @expected@
  (rec (type $check (func (param (ref eq)) (result i32))) (type (func (param i32 i64))))
  (rec (type $optional (func (param eqref) (result i32))) (type (func (param i32 i64))))
  (import "p" "make" (func $make (result (ref $expected))))
  (import "observer" "check" (func $matches (type $check)))
  (import "consumer" "optional" (func $accepts (type $optional)))
  (import "consumer" "run" (func $run (result (ref $expected))))
  (func (export "results") (result i32 i32 i32)
    (call $matches (call $run))
    (call $accepts (ref.null eq))
    (call $accepts (call $make))))
(assert_return (invoke "results") (i32.const 1) (i32.const 1) (i32.const 1))

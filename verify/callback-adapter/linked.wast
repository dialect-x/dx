(register "p" $predicate-alias)
@linked@
(assert_return (invoke "run") (i32.const 11))
(assert_return (invoke $predicate-host "verify" (i32.const 1) (i32.const 1) (i32.const 0)))
@mismatch@
(register "integer")
(module
  (rec (type $count (func (param i32) (result i32))) (type (func (param i64 i32))))
  (import "integer" "again" (func (param i32 i32) (result i32)))
  (import "predicate" "forward" (func (type $count)))
  (export "again" (func 0))
  (export "forward" (func 1)))
(register "p")
(assert_unlinkable @linked@ "incompatible import type for `p::again`")
(module
  (rec (type $decide (func (param i32 i32) (result i32))) (type (func (param i32 i64 i64))))
  (import "predicate" "again" (func (type $decide)))
  (import "integer" "forward" (func (param i32) (result i32)))
  (export "again" (func 0))
  (export "forward" (func 1)))
(register "p")
(assert_unlinkable @linked@ "incompatible import type for `p::forward`")

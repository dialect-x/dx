;; Observe the exact returned bits without normalizing again in the checker.
(module
  (rec (type $flag (func (param i32) (result i32))) (type (func (param i32 i64))))
  (import "operand" "normalized" (func $normalized (type $flag)))
  (func (export "normalized") (param i32) (result i32) local.get 0 call $normalized))
(register "raw")

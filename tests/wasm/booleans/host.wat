(module
  ;; The second type tags the i32 to bool signature in the dX ABI.
  (rec (type $flag (func (param i32) (result i32))) (type (func (param i32 i64))))
  (import "test" "mark" (func $mark (param i32) (result i32)))
  ;; Records each operand and returns it unmodified.
  (export "visit" (func $mark))
  ;; Supplies raw host bits without normalizing the boolean.
  (func (export "enabled") (type $flag) (param i32) (result i32) local.get 0))

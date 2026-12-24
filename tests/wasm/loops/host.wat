(module
  (rec (type $flag (func (param i32) (result i32))) (type (func (param i32 i64))))
  (import "test" "mark" (func $mark (param i32) (result i32)))
  ;; Records a cursor read separately from the nonnegative values in the loop.
  (func (export "read") i32.const -1 call $mark drop)
  ;; Records each visit and rejects two in a guard.
  (func (export "visit") (type $flag) (param i32) (result i32)
    local.get 0 call $mark i32.const 2 i32.ne))

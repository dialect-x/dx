(module
  (type $step (func (param i32) (result i32)))
  (rec (type $left (struct (field (ref null $right) (ref $step))))
    (type $right (struct (field (ref null $left) (ref $step)))))
  (import "lib" "left" (func (param (ref null $right)) (result (ref $left))))
  (export "left" (func 0)))

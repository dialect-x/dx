(module
  (import "m" "left" (func $left (result structref)))
  (import "m" "right" (func $right (result eqref)))
  (func (export "same") (result i32) call $left call $right ref.eq))

(module
  (import "m" "left" (func $left (result (ref struct))))
  (import "m" "right" (func $right (result arrayref)))
  (import "m" "flag" (func $flag (result i32)))
  (func (export "choose") (result (ref eq))
    call $left call $right ref.as_non_null call $flag select (result (ref eq)))
  (func (export "maybe") (result eqref)
    call $left call $right call $flag select (result eqref)))

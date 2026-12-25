(module
  (import "values" "head" (func $head (result eqref)))
  (import "values" "tail" (func $tail (result eqref)))
  (import "use" "apply" (func $apply (param eqref i32) (result i32)))
  (func (export "head") (result i32) call $head i32.const 41 call $apply)
  (func (export "tail") (result i32) call $tail i32.const 41 call $apply))
(assert_return (invoke "head") (i32.const 42))
(assert_trap (invoke "tail") "cast failure")

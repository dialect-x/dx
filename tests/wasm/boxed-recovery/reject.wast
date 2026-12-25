(module
  (import "wrong" "get" (func $get (result eqref)))
  (import "use" "read" (func $read (param eqref) (result i32)))
  (func (export "run") (result i32) call $get call $read))
(assert_trap (invoke "run") "cast failure")

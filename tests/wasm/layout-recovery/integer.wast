(register "client")
(module
  (import "client" "read" (func $read (param i32) (result anyref)))
  (func (export "run") (param i32) (result i32)
    local.get 0 call $read ref.cast (ref i31) i31.get_s))
(assert_return (invoke "run" (i32.const -1073741824)) (i32.const -1073741824))
(assert_return (invoke "run" (i32.const 0)) (i32.const 0))
(assert_return (invoke "run" (i32.const 1073741823)) (i32.const 1073741823))

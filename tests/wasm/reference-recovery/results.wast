(module
  (import "repeat" "repeat" (func $repeat (result anyref)))
  (import "mixed" "mixed" (func $mixed (param i32) (result i32 anyref)))
  (func (export "loop") (result i32) call $repeat ref.cast (ref i31) i31.get_s)
  (func (export "inner") (result i32 i32) i32.const 0 call $mixed ref.is_null)
  (func (export "outer") (result i32 i32) i32.const -1 call $mixed ref.cast (ref i31) i31.get_s))
(assert_return (invoke "loop") (i32.const 13))
(assert_return (invoke "inner") (i32.const 7) (i32.const 1))
(assert_return (invoke "outer") (i32.const 3) (i32.const 12))

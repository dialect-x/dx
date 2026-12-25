(register "types")
(module
  (type $parent (sub (func (param eqref) (result anyref))))
  (type $final (func (param eqref) (result anyref)))
  (import "types" "child" (func $child (type $parent)))
  (import "types" "up" (func $up (result (ref $parent))))
  (import "types" "call" (func $call (type $final)))
  (func (export "run") (result i32)
    i32.const 1 ref.i31 call $child ref.is_null
    i32.const 2 ref.i31 call $up call_ref $parent ref.is_null i32.add
    i32.const 3 ref.i31 call $call ref.is_null i32.add))
(assert_return (invoke "run") (i32.const 3))

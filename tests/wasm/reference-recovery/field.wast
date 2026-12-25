(assert_return (invoke "defaults") (i32.const 6))
(assert_return (invoke "call" (i32.const 13)) (i32.const 14))
(assert_trap (invoke "nullCall") "null function reference")
(assert_return (invoke "present") (i32.const 42))
(register "box")
(module
  (type $marker (struct))
  (import "box" "swap" (func $swap (param eqref eqref) (result eqref)))
  (func (export "identity") (result i32) (local (ref $marker))
    struct.new $marker local.tee 0 ref.null eq call $swap local.get 0 ref.eq
    ref.null eq local.get 0 call $swap ref.is_null i32.and))
(assert_return (invoke "identity") (i32.const 1))

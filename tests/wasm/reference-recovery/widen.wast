(register "widen")
(module
  (type $box (struct))
  (import "widen" "object" (func $object (param anyref i32) (result anyref)))
  (import "widen" "widen" (func $widen (param i32 i32) (result anyref)))
  (func (export "object") (result i32 i32) (local (ref $box))
    struct.new $box local.tee 0 i32.const 0 call $object ref.cast (ref eq) local.get 0 ref.eq
    local.get 0 i32.const 1 call $object ref.is_null)
  (func (export "null") (param i32) (result i32)
    ref.null any local.get 0 call $object ref.is_null)
  (func (export "number") (result i32 i32)
    i32.const 42 i32.const 0 call $widen ref.cast (ref i31) i31.get_s
    i32.const 42 i32.const 1 call $widen ref.is_null))
(assert_return (invoke "object") (i32.const 1) (i32.const 1))
(assert_return (invoke "null" (i32.const 0)) (i32.const 1))
(assert_return (invoke "null" (i32.const 1)) (i32.const 1))
(assert_return (invoke "number") (i32.const 42) (i32.const 1))

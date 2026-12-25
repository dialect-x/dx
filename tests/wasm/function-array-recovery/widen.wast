(module
  (type $callback (func (result i32)))
  (import "api" "widen" (func $widen (result funcref)))
  (func (export "call") (result i32)
    call $widen ref.cast (ref $callback) call_ref $callback))
(assert_return (invoke "call") (i32.const 2))

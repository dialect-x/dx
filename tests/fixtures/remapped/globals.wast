(module (global (export "seed") i32 (i32.const 20)))
(register "host")
;; COMMAND
(register "globals" $globals)
(assert_return (get $globals "copy") (i32.const 42))
(module $offsets
  (rec (type $size (func (result i32))))
  (import "globals" "heap" (memory 1))
  (import "globals" "slots" (table 2 funcref))
  (func (export "byte") (result i32) i32.const 7 i32.load8_u)
  (func (export "size") (result i32) i32.const 1 call_indirect (type $size)))
(assert_return (invoke $offsets "byte") (i32.const 42))
(assert_return (invoke $offsets "size") (i32.const 3))

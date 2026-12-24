(assert_return (invoke "read" (i32.const 1) (i32.const 41)) (i32.const 42))
(assert_return (invoke "read" (i32.const 0) (i32.const 41)) (i32.const 6))

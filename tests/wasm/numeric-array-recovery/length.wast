(assert_return (invoke "length" (i32.const 0)) (i32.const 0))
(assert_return (get $ticks "count") (i32.const 2))
(assert_return (invoke "length" (i32.const 3)) (i32.const 3))
(assert_return (get $ticks "count") (i32.const 4))

(assert_return (invoke "same") (i32.const 1))
(assert_return (invoke "distinct") (i32.const 0))
(assert_return (invoke "read" (i32.const -42)) (i32.const -42))
(assert_trap (invoke "missing") "null reference")

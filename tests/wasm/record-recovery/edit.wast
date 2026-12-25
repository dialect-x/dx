(assert_return (invoke "edit" (i32.const 20)) (i32.const -13))
(assert_return (invoke "edit" (i32.const -11)) (i32.const 18))
(assert_return (invoke "immutable") (i64.const 0))
(assert_trap (invoke "missing") "null reference")

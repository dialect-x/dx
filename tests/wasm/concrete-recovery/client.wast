(assert_return (invoke "run") (i32.const 42))
(assert_return (invoke "same") (i32.const 1))
(assert_return (invoke "none") (i32.const 1))
(assert_trap (invoke "trap") "null function reference")

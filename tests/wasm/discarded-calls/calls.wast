(assert_return (invoke $arguments "run" (i32.const 1)) (i32.const 0))
(assert_return (invoke $effects "arguments") (i32.const 1))
(assert_trap (invoke $arguments "run" (i32.const 0)) "integer divide by zero")
(assert_return (invoke $effects "arguments-trap") (i32.const 1))

(assert_return (invoke $live "answer") (i32.const 42))
(assert_return (invoke $effects "live") (i32.const 1))
(assert_return (invoke $live "increment" (i32.const 6)) (i32.const 7))

(assert_return (invoke $closure-effects "run" (i32.const 2)) (i32.const 63))
(assert_return (invoke $effects "update") (i32.const 1))
(assert_trap (invoke $closure-effects "run" (i32.const 0)) "integer divide by zero")
(assert_return (invoke $effects "update-trap") (i32.const 1))

(assert_return (invoke $constructor-effects "run" (i32.const 1)) (i32.const 42))
(assert_return (invoke $effects "constructors") (i32.const 1))
(assert_trap (invoke $constructor-effects "run" (i32.const 0)) "integer divide by zero")
(assert_return (invoke $effects "constructors-trap") (i32.const 1))
(assert_return (invoke $identity "run") (i32.const 1))

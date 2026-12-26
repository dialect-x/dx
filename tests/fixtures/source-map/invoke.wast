(module $host
  (func (export "change") (param i32) (result i32)
    local.get 0 i32.const 2 i32.mul))
(register "host" $host)

;; The test runner inserts the three compiled modules here.
;; MODULES

(assert_return (invoke $example "move" (i32.const 20)) (i32.const 42))
(assert_trap (invoke $example "move" (i32.const 0)) "unreachable")
(assert_return (invoke $direct "run" (i32.const 10)) (i32.const 21))
(assert_return (invoke $direct "run" (i32.const 30)) (i32.const 61))
(assert_return (invoke $indirect "run" (i32.const 10)) (i32.const 27))
(assert_return (invoke $indirect "run" (i32.const 30)) (i32.const 87))

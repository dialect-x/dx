(assert_return (invoke "invoke" (i32.const -7)))
(assert_return (invoke "forward" (i32.const 0)))
(assert_return (invoke $entry-host "take") (i32.const 6))
(register "client")
(module
  (import "integer" "write" (func $write (param i32)))
  (import "client" "targets" (table 1 funcref))
  (elem (i32.const 0) func $write))
(assert_trap (invoke $entry-client "invoke" (i32.const 1)) "indirect call type mismatch")

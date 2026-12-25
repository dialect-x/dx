(register "slots")
(assert_return (invoke "run" (i32.const 0)) (i32.const 42))
(assert_trap (invoke "run" (i32.const 1)) "null reference")
(module
  (type $step (func (param i32) (result i32)))
  (import "slots" "slots" (table 2 (ref null $step)))
  (func (export "copy") i32.const 1 i32.const 0 table.get 0 table.set 0))
(invoke "copy")
(assert_return (invoke $slots "run" (i32.const 1)) (i32.const 42))

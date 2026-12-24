(module $reader
  (type $step (func (param i32) (result i32)))
  (import "env" "slots" (table $slots 2 3 (ref $step)))
  (func (export "read") (result i32)
    i32.const 20 i32.const 1 call_indirect $slots (type $step)))
(assert_return (invoke $reader "read") (i32.const 21))

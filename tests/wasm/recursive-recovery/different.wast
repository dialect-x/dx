(module
  (rec (type $x (struct (field i32) (field (mut (ref null $y)))))
    (type $y (struct (field (ref null $x)))))
  (import "original" "other" (func $other (result (ref $x))))
  (import "rebuilt" "read" (func $read (param (ref $x)) (result i32)))
  (func (export "value") (result i32) call $other call $read))
(assert_return (invoke "value") (i32.const 0))
(assert_unlinkable
  (module
    (rec (type $a (struct (field i32) (field (mut (ref null $b)))))
      (type $b (struct (field (ref $a)))))
    (import "rebuilt" "read" (func (param (ref $a)) (result i32))))
  "incompatible import type")

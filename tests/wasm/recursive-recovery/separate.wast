(module
  (rec (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (type $other (array (mut (ref null $n))))
  (import "make" "other" (func $other (result (ref $other))))
  (import "use" "length" (func $length (param (ref $other)) (result i32)))
  (func (export "size") (result i32) call $other call $length))
(assert_return (invoke "size") (i32.const 2))
(assert_unlinkable
  (module
    (rec (type $n (struct (field (mut (ref null $a)))))
      (type $a (array (mut (ref null $n)))))
    (import "use" "length" (func (param (ref $a)) (result i32))))
  "incompatible import type")

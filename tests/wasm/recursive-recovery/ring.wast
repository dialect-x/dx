(module
  (rec (type $a (struct (field (ref null $b))))
    (type $b (struct (field (ref null $c))))
    (type $c (struct (field (ref null $a)))))
  (import "original" "a" (func $new (result (ref $a))))
  (import "original" "b" (func $wrap (param (ref $a)) (result (ref $b))))
  (import "rebuilt" "b" (func $other (param (ref $a)) (result (ref $b))))
  (import "original" "read" (func $read (param (ref $b)) (result (ref null $a))))
  (import "rebuilt" "read" (func $get (param (ref $b)) (result (ref null $a))))
  (func (export "ring") (result i32 i32) (local (ref $a))
    call $new local.tee 0 call $other call $read local.get 0 ref.eq
    local.get 0 call $wrap call $get local.get 0 ref.eq))
(assert_return (invoke "ring") (i32.const 1) (i32.const 1))

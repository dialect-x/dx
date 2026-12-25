(module
  (rec
    (type $left (struct (field (ref null $rightArray))))
    (type $right (struct (field (ref null $leftArray))))
    (type $leftArray (array (mut (ref null $left))))
    (type $rightArray (array (mut (ref null $right)))))
  (import "make" "left" (func $a (result (ref $leftArray))))
  (import "use" "right" (func $b (result (ref $rightArray))))
  (import "use" "put" (func $put (param (ref $leftArray) (ref $rightArray))))
  (import "make" "read" (func $read (param (ref $leftArray)) (result (ref null $rightArray))))
  (func (export "same") (result i32) (local (ref $leftArray) (ref $rightArray))
    call $a local.tee 0 call $b local.tee 1 call $put
    local.get 0 call $read local.get 1 ref.eq))
(assert_return (invoke "same") (i32.const 1))

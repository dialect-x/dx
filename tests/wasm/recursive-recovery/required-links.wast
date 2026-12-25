(module
  (type $required (struct (field (ref $required)) (field (ref null $required))))
  (type $optional (struct (field (ref null $optional)) (field (ref null $optional))))
  (import "original" "empty" (func $empty (result (ref $optional))))
  (import "rebuilt" "required" (func $required (param (ref null $required)) (result i32)))
  (import "rebuilt" "right" (func $right (param (ref $optional)) (result (ref null $optional))))
  (func (export "links") (result i32 i32)
    ref.null $required call $required
    call $empty call $right ref.is_null))
(assert_return (invoke "links") (i32.const 1) (i32.const 1))

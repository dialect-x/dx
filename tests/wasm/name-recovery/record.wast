(module
  (type $node (struct (field (ref null $node))))
  (import "maker" "make" (func $make (result (ref $node))))
  (import "reader" "empty" (func $empty (param (ref $node)) (result i32)))
  (import "reader" "read" (func $read (result i32)))
  (import "reader" "cast" (func $cast (result structref)))
  (func (export "check") (result i32 i32 i32)
    call $make call $empty call $read call $cast ref.is_null))
(assert_return (invoke "check") (i32.const 1) (i32.const 42) (i32.const 0))

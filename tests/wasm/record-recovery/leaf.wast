(module
  (type $leaf (struct (field i32)))
  (import "maker" "new" (func $new (param i32) (result (ref $leaf))))
  (import "lib" "id" (func $id (param (ref null $leaf)) (result (ref null $leaf))))
  (import "lib" "value" (func $value (param (ref $leaf)) (result i32)))
  (func (export "check") (result i32 i32 i32)
    (local $item (ref $leaf))
    ref.null none call $id ref.is_null
    i32.const 42 call $new local.tee $item call $id local.get $item ref.eq
    local.get $item call $value))
(assert_return (invoke "check") (i32.const 1) (i32.const 1) (i32.const 42))

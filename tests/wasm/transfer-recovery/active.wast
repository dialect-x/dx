(module
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i32))))
  (import "api" "seed" (func $seed (result (ref $leaf))))
  (import "api" "read" (func $read (param i32) (result (ref null $base))))
  (import "api" "value" (func $value (result i32)))
  (func (export "active") (result i32 i32 i32)
    i32.const 0 call $read call $seed ref.eq
    call $value
    i32.const 2 call $read ref.is_null))
(assert_return (invoke "active") (i32.const 1) (i32.const 19) (i32.const 1))

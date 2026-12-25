(module
  (type $item (sub (struct (field i32))))
  (type $detail (sub final $item (struct (field i32) (field i64))))
  (type $base (sub (struct (field (ref null $item)))))
  (type $leaf (sub final $base (struct (field (ref $detail)))))
  (import "make" "make" (func $make (param i32 i64) (result (ref $leaf))))
  (import "make" "detail" (func $detail (param (ref $leaf)) (result (ref $detail))))
  (import "use" "first" (func $first (param (ref $base)) (result (ref null $item))))
  (import "use" "wide" (func $wide (param (ref $leaf)) (result (ref null $item))))
  (func (export "detail") (result i32 i32) (local (ref $leaf))
    i32.const 42 i64.const 17 call $make local.tee 0 call $first local.get 0 call $detail ref.eq
    local.get 0 call $wide local.get 0 call $detail ref.eq))
(assert_return (invoke "detail") (i32.const 1) (i32.const 1))

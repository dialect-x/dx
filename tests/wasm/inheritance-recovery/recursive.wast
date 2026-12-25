(module
  (rec
    (type $root (sub (struct (field (mut (ref null $leaf))))))
    (type $leaf (sub final $root (struct (field (mut (ref null $leaf))) (field i32)))))
  (import "make" "make" (func $new (param i32) (result (ref $leaf))))
  (import "make" "next" (func $read (param (ref $leaf)) (result (ref null $leaf))))
  (import "use" "next" (func $before (param (ref $leaf)) (result (ref null $leaf))))
  (import "use" "link" (func $link (param (ref $root) (ref $leaf))))
  (func (export "cycle") (result i32 i32) (local (ref $leaf))
    i32.const 42 call $new local.tee 0 call $before ref.is_null
    local.get 0 local.get 0 call $link
    local.get 0 call $read local.get 0 ref.eq))
(assert_return (invoke "cycle") (i32.const 1) (i32.const 1))

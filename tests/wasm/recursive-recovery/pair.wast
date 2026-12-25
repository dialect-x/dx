(module
  (rec (type $a (struct (field i32) (field (mut (ref null $b)))))
    (type $b (struct (field (ref $a)))))
  (import "single" "left" (func $single (param i32) (result (ref $a))))
  (import "make" "left" (func $left (param i32) (result (ref $a))))
  (import "use" "right" (func $right (param (ref $a)) (result (ref $b))))
  (import "make" "back" (func $back (param (ref $b)) (result (ref $a))))
  (import "make" "read" (func $read (param (ref $b)) (result i32)))
  (import "use" "connect" (func $connect (param (ref $a) (ref null $b))))
  (import "make" "connect" (func $clear (param (ref $a) (ref null $b))))
  (import "make" "next" (func $next (param (ref $a)) (result (ref null $b))))
  (import "use" "next" (func $peek (param (ref $a)) (result (ref null $b))))
  (func (export "pair") (result i32 i32 i32 i32 i32) (local $l (ref $a)) (local $r (ref $b))
    i32.const 5 call $single call $next ref.is_null
    i32.const 42 call $left local.tee $l call $right local.tee $r call $back local.get $l ref.eq
    local.get $r call $read
    local.get $l local.get $r call $connect
    local.get $l call $next local.get $r ref.eq
    local.get $l ref.null $b call $clear
    local.get $l call $peek ref.is_null))
(assert_return (invoke "pair") (i32.const 1) (i32.const 1) (i32.const 42) (i32.const 1) (i32.const 1))

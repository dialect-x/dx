(register "client")
(module
  (rec (type $shape (struct (field i8))) (type $root (sub (array i8))))
  (rec (type $left (sub final $root (array i8))) (type $right (sub final $root (array i8))))
  (import "client" "pair" (func $pair (param i32) (result (ref $left) i32)))
  (import "api" "read" (func $read (param anyref) (result i32)))
  (func (export "both") (result i32 i32) (local $tag i32)
    i32.const 128 call $pair local.set $tag call $read local.get $tag))
(assert_return (invoke "both") (i32.const -128) (i32.const -1))

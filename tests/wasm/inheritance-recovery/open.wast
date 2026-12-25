(module
  (type $base (sub (struct (field i32))))
  (type $fixed (struct (field i32)))
  (type $child (sub final $base (struct (field i32) (field i64))))
  (import "child" "make" (func $child (result (ref $child))))
  (import "make" "make" (func $make (param i32) (result (ref $base))))
  (import "make" "fixed" (func $fixed (param i32) (result (ref $fixed))))
  (import "use" "read" (func $read (param (ref $base)) (result i32)))
  (import "use" "get" (func $get (param (ref $fixed)) (result i32)))
  (import "single-make" "make" (func $new (param i32) (result (ref $base))))
  (import "single-read" "read" (func $one (param (ref $base)) (result i32)))
  (func (export "read") (result i32 i32 i32 i32 i32)
    call $child call $read
    i32.const 42 call $make call $read
    i32.const -5 call $fixed call $get
    i32.const 7 call $make call $one
    i32.const 8 call $new call $read))
(assert_return (invoke "read") (i32.const 37) (i32.const 42) (i32.const -5) (i32.const 7) (i32.const 8))
(assert_unlinkable
  (module
    (type $fixed (struct (field i32)))
    (import "use" "read" (func (param (ref $fixed)) (result i32))))
  "incompatible import type")

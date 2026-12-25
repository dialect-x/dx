(module
  (type $f (func (param i32) (result i32)))
  (type $root (sub (struct (field (mut (ref null $f))) (field (mut funcref)) (field funcref) (field funcref))))
  (type $leaf (sub final $root (struct (field (mut (ref null $f))) (field (mut funcref))
    (field (ref $f)) (field nullfuncref))))
  (type $new (func (param (ref $f)) (result (ref $leaf))))
  (import "writer" "inc" (func $first (type $f)))
  (import "reader" "inc" (func $second (type $f)))
  (import "reader" "make" (func $make (type $new)))
  (import "writer" "make" (func $other (type $new)))
  (import "reader" "first" (func $original (param (ref $root)) (result funcref)))
  (import "writer" "write" (func $write (param (ref $root) (ref null $f))))
  (import "writer" "erase" (func $erase (param (ref $root) funcref)))
  (import "reader" "read" (func $read (param (ref $leaf)) (result funcref)))
  (import "writer" "run" (func $before (param (ref $leaf)) (result i32)))
  (import "reader" "run" (func $run (param (ref $leaf)) (result i32)))
  (import "single" "run" (func $single (param (ref $leaf)) (result i32)))
  (elem declare func $first $second $other)
  (global $item (mut (ref null $leaf)) ref.null $leaf)
  (func $get (result (ref $leaf)) global.get $item ref.as_non_null)
  (func (export "start") (result i32)
    ref.func $first call $make global.set $item
    i32.const 41 call $get call $original ref.cast (ref $f) call_ref $f)
  (func (export "before") call $get call $before drop)
  (func (export "update") (result i32 i32 i32 i32)
    call $get ref.func $second call $write
    call $get call $run call $get call $single
    call $get ref.func $other call $erase
    i32.const 41 ref.func $first call $get call $read ref.cast (ref $new) call_ref $new
    call $original ref.cast (ref $f) call_ref $f
    call $get ref.null func call $erase call $get call $read ref.is_null
    call $get ref.null $f call $write)
  (func (export "after") call $get call $run drop))
(assert_return (invoke "start") (i32.const 42))
(assert_trap (invoke "before") "null function reference")
(assert_return (invoke "update") (i32.const 42) (i32.const 42) (i32.const 42) (i32.const 1))
(assert_trap (invoke "after") "null function reference")

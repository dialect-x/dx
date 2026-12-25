(module
  (rec (type $shape (struct (field i8))) (type $root (sub (array i8))))
  (rec (type $left (sub final $root (array i8))) (type $right (sub final $root (array i8))))
  (import "api" "make" (func $make (param i32) (result (ref $left))))
  (import "api" "other" (func $other (result (ref $right))))
  (import "api" "record" (func $record (result anyref)))
  (import "reader" "read" (func $read (param anyref) (result i32)))
  (global $a (mut anyref) ref.null any)
  (global $b (mut anyref) ref.null any)
  (global $r (mut anyref) ref.null any)
  (func $init
    i32.const 255 call $make global.set $a
    call $other global.set $b
    call $record global.set $r)
  (start $init)
  (func (export "left") (result anyref) global.get $a)
  (func (export "right") (result anyref) global.get $b)
  (func (export "record") (result anyref) global.get $r)
  (func (export "read") (result i32) global.get $a call $read)
  (func (export "wrong") global.get $b call $read drop))
(register "values")
(assert_return (invoke "read") (i32.const -1))
(assert_trap (invoke "wrong") "cast failure")

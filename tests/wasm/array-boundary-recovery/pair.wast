(module
  (type $buf (array (mut i8)))
  (type $words (array (mut i32)))
  (import "p" "make" (func $make (param i32) (result (ref $buf) (ref $words))))
  (import "single" "again" (func $again (param (ref null $buf)) (result (ref null $buf))))
  (global $b (mut (ref null $buf)) ref.null $buf)
  (global $w (mut (ref null $words)) ref.null $words)
  (func (export "buf") (result (ref $buf)) global.get $b ref.as_non_null)
  (func (export "words") (result (ref $words)) global.get $w ref.as_non_null)
  (func (export "start") (result i32)
    i32.const 511 call $make global.set $w global.set $b
    global.get $b call $again global.get $b ref.eq))
(register "pair")
(assert_return (invoke "start") (i32.const 1))

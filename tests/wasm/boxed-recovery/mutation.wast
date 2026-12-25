(module
  (type $words (array (mut i32)))
  (type $box (struct (field (ref $words))))
  (import "client" "make" (func $make (param i32) (result (ref $box))))
  (import "selected" "read" (func $read (param eqref) (result i32)))
  (import "lib" "read" (func $observe (param eqref) (result i32)))
  (import "lib" "write" (func $reset (param (ref $box) i32)))
  (type $write (func (param (ref $box) i32)))
  (import "words" "write" (func $original (type $write)))
  (import "words-all" "write" (func $rebuilt (type $write)))
  (import "words-again" "write" (func $again (type $write)))
  (elem declare func $original $rebuilt $again)
  (func $check (param $box (ref $box)) (param $writer (ref $write))
    local.get $box call $read i32.const 42 i32.ne if unreachable end
    local.get $box i32.const -1 local.get $writer call_ref $write
    local.get $box call $observe i32.const -1 i32.ne if unreachable end
    local.get $box i32.const 42 call $reset)
  (func (export "run") (result i32) (local $box (ref $box))
    i32.const 42 call $make local.tee $box ref.func $original call $check
    local.get $box ref.func $rebuilt call $check
    local.get $box ref.func $again call $check
    local.get $box call $read))
(assert_return (invoke "run") (i32.const 42))

(module
  (type $cell (struct (field i32)))
  (type $root (sub (struct (field (ref $cell)) (field (mut (ref null $cell))))))
  (type $leaf (sub final $root (struct (field (ref $cell)) (field (mut (ref null $cell))) (field i32))))
  (import "single" "keep" (func $keep (param (ref $leaf)) (result (ref $leaf))))
  (import "reader" "cell" (func $initial (param i32) (result (ref $cell))))
  (import "writer" "cell" (func $replace (param i32) (result (ref $cell))))
  (import "reader" "make" (func $make (param (ref $cell)) (result (ref $leaf))))
  (import "writer" "first" (func $before (param (ref $root)) (result (ref $cell))))
  (import "reader" "first" (func $after (param (ref $root)) (result (ref $cell))))
  (import "reader" "read" (func $read (param (ref $leaf)) (result (ref null $cell))))
  (import "writer" "write" (func $write (param (ref $root) (ref null $cell))))
  (func (export "exchange") (result i32 i32 i32 i32 i32)
    (local $a (ref $cell)) (local $b (ref $cell)) (local $x (ref $leaf))
    i32.const 11 call $initial local.set $a
    i32.const 42 call $replace local.set $b
    local.get $a call $make call $keep local.tee $x call $before local.get $a ref.eq
    local.get $x call $read ref.is_null
    local.get $x local.get $b call $write
    local.get $x call $read local.get $b ref.eq
    local.get $x call $after local.get $a ref.eq
    local.get $x ref.null $cell call $write
    local.get $x call $read ref.is_null))
(assert_return (invoke "exchange") (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1))

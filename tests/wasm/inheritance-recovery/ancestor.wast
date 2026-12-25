(module
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)) (field i64))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
  (import "make" "make" (func $make (param i32 i64 i32) (result (ref $leaf))))
  (import "use" "root" (func $root (param (ref null $leaf)) (result (ref null $base))))
  (import "use" "middle" (func $middle (param (ref $leaf)) (result (ref $mid))))
  (import "use" "read" (func $read (param (ref $base)) (result i32)))
  (import "use" "write" (func $write (param (ref $leaf) i32)))
  (import "use" "wide" (func $wide (param (ref $mid)) (result i64)))
  (import "use" "last" (func $last (param (ref $leaf)) (result i32)))
  (import "direct" "root" (func $base (param (ref null $leaf)) (result (ref null $base))))
  (import "direct" "middle" (func $mid (param (ref $leaf)) (result (ref $mid))))
  (import "original" "read" (func $after (param (ref $base)) (result i32)))
  (func (export "update") (result i32 i32 i32 i32 i64 i32 i32) (local (ref $leaf))
    ref.null $leaf call $root ref.is_null
    i32.const 37 i64.const 9007199254740993 i32.const 5 call $make local.set 0
    local.get 0 call $root local.get 0 ref.eq
    local.get 0 call $middle local.get 0 ref.eq
    local.get 0 call $read
    local.get 0 call $mid call $wide
    local.get 0 i32.const 42 call $write
    local.get 0 call $base ref.as_non_null call $after
    local.get 0 call $last))
(assert_return (invoke "update") (i32.const 1) (i32.const 1) (i32.const 1)
  (i32.const 37) (i64.const 9007199254740993) (i32.const 42) (i32.const 5))
(assert_unlinkable
  (module
    (type $empty (sub (struct)))
    (type $mid (sub $empty (struct (field (mut i32)) (field i64))))
    (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
    (import "use" "last" (func (param (ref $leaf)) (result i32))))
  "incompatible import type")

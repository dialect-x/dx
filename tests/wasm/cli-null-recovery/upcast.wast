(module
  (type $base (sub (struct (field i32))))
  (type $leaf (sub final $base (struct (field i32) (field i64))))
  (type $items (sub (array (mut i32))))
  (type $lane (sub final $items (array (mut i32))))
  (type $words (array (mut i32)))
  (import "make" "point" (func $point (result (ref $leaf))))
  (import "make" "lane" (func $lane (result (ref $lane))))
  (import "make" "words" (func $words (result (ref $words))))
  (import "use" "calls" (global $calls (mut i32)))
  (import "use" "up" (func $up (param (ref null $leaf)) (result (ref null $base))))
  (import "use" "present" (func $present (param (ref null $leaf)) (result i32)))
  (import "use" "required" (func $required (param (ref null $lane)) (result (ref $items))))
  (import "use" "first" (func $first (param (ref null $lane)) (result i32)))
  (import "use" "read" (func $read (param arrayref) (result i32)))
  (import "use" "other" (func $other (param arrayref) (result arrayref)))
  (global $xs (mut (ref null $lane)) ref.null $lane)
  (func (export "up") (result i32 i32 i32 i32 i32 i32)
    (local $p (ref $leaf))
    call $point local.tee $p call $up local.get $p ref.eq
    ref.null $leaf call $up ref.is_null
    global.get $calls
    local.get $p call $present
    ref.null $leaf call $present
    call $lane global.set $xs
    global.get $xs call $required global.get $xs ref.eq)
  (func (export "missing") ref.null $lane call $required drop)
  (func (export "arrays") (result i32 i32 i32 i32 i32 i32 i32 i32)
    (local $w (ref $words))
    call $words local.set $w
    global.get $xs call $first
    ref.null $lane call $first
    local.get $w call $read
    global.get $xs call $read
    ref.null array call $read
    global.get $xs call $other global.get $xs ref.eq
    local.get $w call $other ref.is_null
    ref.null array call $other ref.is_null))
(assert_return (invoke "up")
  (i32.const 1) (i32.const 1) (i32.const 2) (i32.const 1) (i32.const 0) (i32.const 1))
(assert_trap (invoke "missing") "cast failure")
(assert_return (invoke "arrays")
  (i32.const 41) (i32.const 1) (i32.const 43) (i32.const -1) (i32.const -1)
  (i32.const 1) (i32.const 1) (i32.const 1))

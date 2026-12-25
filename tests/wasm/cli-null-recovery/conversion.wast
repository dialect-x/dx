(module
  (type $box (struct (field f64)))
  (import "host" "seed" (global $seed (ref extern)))
  (import "make" "make" (func $make (result (ref extern))))
  (import "make" "internal" (func $in (param externref) (result anyref)))
  (import "make" "external" (func $out (param anyref) (result externref)))
  (import "use" "internal" (func $back-in (param externref) (result anyref)))
  (import "use" "external" (func $back-out (param anyref) (result externref)))
  (import "use" "read" (func $read (param (ref extern)) (result i32)))
  (import "use" "required" (func $required (param (ref extern)) (result (ref any))))
  (import "use" "slot" (func $slot (param i32) (result anyref)))
  (import "use" "empty" (func $empty (result anyref)))
  (import "use" "outside" (func $outside (result externref)))
  (func $seed (result eqref) global.get $seed any.convert_extern ref.cast (ref eq))
  (func (export "initial") (result i32 i32 i32 i32 i32)
    i32.const 0 call $slot ref.cast (ref eq) call $seed ref.eq
    i32.const 1 call $slot ref.cast (ref i31) i31.get_s
    i32.const 2 call $slot ref.is_null
    call $outside any.convert_extern ref.cast (ref eq) call $seed ref.eq
    call $empty ref.is_null)
  (func (export "wrong") global.get $seed call $read drop)
  (func (export "missing") ref.null extern ref.as_non_null call $required drop)
  (func (export "nulls") (result i32 i32)
    ref.null extern call $in call $back-out ref.is_null
    ref.null any call $out call $back-in ref.is_null)
  ;; Compare both directions and the conversion that requires a non-null argument.
  (func $roundtrip (export "roundtrip") (param (ref extern)) (result externref externref externref)
    local.get 0 call $in call $back-out
    local.get 0 any.convert_extern call $out call $back-in extern.convert_any
    local.get 0 call $required extern.convert_any)
  (func $same (param (ref eq)) (result i32 i32 i32)
    (local $a externref) (local $b externref) (local $c externref)
    local.get 0 extern.convert_any call $roundtrip local.set $c local.set $b local.set $a
    local.get $a any.convert_extern ref.cast (ref eq) local.get 0 ref.eq
    local.get $b any.convert_extern ref.cast (ref eq) local.get 0 ref.eq
    local.get $c any.convert_extern ref.cast (ref eq) local.get 0 ref.eq)
  (func (export "seed") (result i32 i32 i32) call $seed ref.as_non_null call $same)
  (func (export "array") (result i32 i32 i32 i32)
    (local $xs (ref extern))
    call $make local.tee $xs call $read
    local.get $xs any.convert_extern ref.cast (ref eq) call $same)
  (func (export "integer") (result i32 i32 i32) i32.const 42 ref.i31 call $same)
  (func (export "boxed") (param f64) (result i32 i32 i32) local.get 0 struct.new $box call $same))
(assert_return (invoke "initial") (i32.const 1) (i32.const 42) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "array") (i32.const 42) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_trap (invoke "wrong") "cast failure")
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "nulls") (i32.const 1) (i32.const 1))
(assert_return (invoke "seed") (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "integer") (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "roundtrip" (ref.extern 1)) (ref.extern 1) (ref.extern 1) (ref.extern 1))
(assert_return (invoke "roundtrip" (ref.extern 2)) (ref.extern 2) (ref.extern 2) (ref.extern 2))
(assert_return (invoke "roundtrip" (ref.extern 3)) (ref.extern 3) (ref.extern 3) (ref.extern 3))
;; A fresh immutable box retains the floating point payload while the reference crosses modules.
(assert_return (invoke "boxed" (f64.const -0)) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "boxed" (f64.const nan)) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_unlinkable
  (module (import "use" "required" (func (param externref) (result (ref any)))))
  "incompatible import type")

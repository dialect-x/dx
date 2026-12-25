(module
  (type $box (struct (field anyref)))
  (type $xs (array (mut anyref)))
  (import "use" "id" (func $id (param anyref) (result anyref)))
  (import "use" "nonNull" (func $nonNull (param (ref any)) (result (ref any))))
  (import "use" "unpack" (func $unpack (param anyref) (result i32)))
  (import "use" "other" (func $other (param anyref) (result anyref)))
  (import "use" "isEq" (func $isEq (param anyref) (result i32)))
  (import "use" "narrow" (func $narrow (param anyref) (result eqref)))
  (import "use" "isNull" (func $isNull (param anyref) (result i32)))
  (import "use" "checked" (func $checked (param anyref) (result i32)))
  (import "use" "held" (func $held (param (ref any) i32) (result (ref any))))
  (import "use" "discard" (func $discard (param (ref any) i32) (result i32)))
  (import "use" "chosen" (func $chosen (param (ref any) i32) (result i32)))
  (import "use" "empty" (func $empty (result anyref)))
  (import "use" "number" (func $number (result anyref)))
  (import "use" "widen" (func $widen (param eqref) (result anyref)))
  (import "use" "box" (func $box (param anyref) (result anyref)))
  (import "make" "wrap" (func $wrap (param anyref) (result (ref eq))))
  (import "use" "unwrap" (func $unwrap (param (ref eq)) (result anyref)))
  (import "make" "values" (func $values (result (ref $xs))))
  (import "use" "read" (func $read (param (ref $xs) i32) (result anyref)))
  (import "use" "save" (func $save (param anyref) (result anyref)))
  (global $array (mut (ref null $xs)) ref.null $xs)
  (func $xs (result (ref $xs)) global.get $array ref.as_non_null)
  (func (export "initial") (result i32 i32 i32 i32)
    call $values global.set $array
    call $xs i32.const 0 call $read ref.is_null
    call $xs i32.const 1 call $read ref.cast (ref i31) i31.get_s
    call $empty ref.is_null
    call $number ref.cast (ref i31) i31.get_s)
  (func $roundtrip (param eqref) (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    (local $wrapped (ref eq))
    local.get 0 call $id ref.cast (ref null eq) local.get 0 ref.eq
    local.get 0 call $box ref.cast (ref null eq) local.get 0 ref.eq
    local.get 0 call $wrap local.tee $wrapped call $isEq
    local.get $wrapped local.get 0 ref.eq
    local.get $wrapped call $unwrap ref.cast (ref null eq) local.get 0 ref.eq
    local.get 0 call $save ref.cast (ref null eq) local.get 0 ref.eq
    local.get 0 call $isNull
    local.get 0 call $isEq
    local.get 0 call $unpack
    local.get 0 call $other ref.is_null
    local.get 0 call $narrow local.get 0 ref.eq
    local.get 0 call $widen ref.cast (ref null eq) local.get 0 ref.eq i32.and)
  (func (export "null") (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    ref.null eq call $roundtrip)
  (func $present (param (ref eq)) (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    local.get 0 call $roundtrip
    local.get 0 call $nonNull ref.cast (ref eq) local.get 0 ref.eq)
  (func (export "int") (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    i32.const 42 ref.i31 call $present)
  (func (export "array") (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    call $xs call $present)
  (func (export "opaque") (param (ref extern))
    (result externref externref i32 externref externref i32 i32 i32 externref externref)
    (local $x (ref any)) (local $wrapped (ref eq))
    local.get 0 any.convert_extern local.set $x
    local.get $x call $id extern.convert_any
    local.get $x call $box extern.convert_any
    local.get $x call $wrap local.tee $wrapped call $isEq
    local.get $wrapped call $unwrap extern.convert_any
    local.get $x call $save extern.convert_any
    local.get $x call $isNull
    local.get $x call $isEq
    local.get $x call $unpack
    local.get $x call $other extern.convert_any
    local.get $x call $nonNull extern.convert_any)
  (func (export "narrow") (param externref) local.get 0 any.convert_extern call $narrow drop)
  (func (export "nonNull") ref.null any ref.as_non_null call $nonNull drop)
  (func (export "checked") (result i32) call $xs call $checked)
  (func (export "missing") ref.null any call $checked drop)
  (func (export "held") (param i32) (result i32)
    call $xs local.get 0 call $held ref.cast (ref eq) call $xs ref.eq)
  (func (export "discard") (param i32) (result i32) call $xs local.get 0 call $discard)
  (func (export "chosen") (param i32) (result i32) call $xs local.get 0 call $chosen))
(assert_return (invoke "initial") (i32.const 1) (i32.const 17) (i32.const 1) (i32.const 42))
(assert_return (invoke "null")
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 1)
  (i32.const 1) (i32.const 0) (i32.const -1) (i32.const 1) (i32.const 1))
(assert_return (invoke "int")
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1)
  (i32.const 0) (i32.const 1) (i32.const 42) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "array")
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1)
  (i32.const 0) (i32.const 1) (i32.const -1) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_return (invoke "opaque" (ref.extern 1))
  (ref.extern 1) (ref.extern 1) (i32.const 1) (ref.extern 1) (ref.extern 1)
  (i32.const 0) (i32.const 0) (i32.const -1) (ref.extern 1) (ref.extern 1))
(assert_trap (invoke "narrow" (ref.extern 1)) "cast failure")
(assert_return (invoke "opaque" (ref.extern 2))
  (ref.extern 2) (ref.extern 2) (i32.const 1) (ref.extern 2) (ref.extern 2)
  (i32.const 0) (i32.const 0) (i32.const -1) (ref.extern 2) (ref.extern 2))
(assert_trap (invoke "narrow" (ref.extern 2)) "cast failure")
(assert_return (invoke "opaque" (ref.extern 3))
  (ref.extern 3) (ref.extern 3) (i32.const 1) (ref.extern 3) (ref.extern 3)
  (i32.const 0) (i32.const 0) (i32.const -1) (ref.extern 3) (ref.extern 3))
(assert_trap (invoke "narrow" (ref.extern 3)) "cast failure")
(assert_trap (invoke "nonNull") "null reference")
(assert_return (invoke "checked") (i32.const 0))
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "held" (i32.const 1)) (i32.const 1))
(assert_trap (invoke "held" (i32.const 0)) "integer divide by zero")
(assert_return (invoke "discard" (i32.const 1)) (i32.const 0))
(assert_trap (invoke "discard" (i32.const 0)) "integer divide by zero")
(assert_return (invoke "chosen" (i32.const 1)) (i32.const 0))
(assert_trap (invoke "chosen" (i32.const 0)) "integer divide by zero")
(assert_unlinkable
  (module (import "use" "nonNull" (func (param anyref) (result (ref any)))))
  "incompatible import type")

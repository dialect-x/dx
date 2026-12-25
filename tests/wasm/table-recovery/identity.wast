(module
  (import "values" "seed" (global $seed (ref struct)))
  (import "values" "items" (global $array (ref array)))
  (import "values" "other" (func $other (result (ref struct))))
  (import "values" "fresh" (func $fresh (result (ref array))))
  (import "m" "cells" (table $cells 4 5 eqref))
  (import "client" "read" (func $read (param i32) (result eqref)))
  (import "client" "save" (func $save (param (ref struct) (ref array))))
  (import "client" "grow" (func $grow (param (ref array)) (result i32)))
  (import "client" "fill" (func $fill (param (ref struct))))
  (import "client" "reset" (func $reset))
  (func $signed (param eqref) (result i32) local.get 0 ref.cast (ref i31) i31.get_s)
  (func (export "initial") (result i32 i32 i32 i32 i32 i32)
    global.get $seed call $other ref.eq
    global.get $array call $fresh ref.eq
    i32.const 0 call $read global.get $seed ref.eq
    i32.const 1 call $read call $signed
    i32.const 2 call $read ref.is_null
    i32.const 3 call $read call $signed)
  (func (export "copy") (result i32 i32 i32)
    call $other global.get $array call $save
    i32.const 0 table.get $cells call $other ref.eq
    i32.const 1 table.get $cells global.get $array ref.eq
    i32.const 2 table.get $cells call $signed)
  (func (export "grow") (result i32 i32)
    global.get $array call $grow
    i32.const 4 call $read global.get $array ref.eq)
  (func (export "fill") (result i32 i32)
    global.get $seed call $fill
    i32.const 0 call $read global.get $seed ref.eq
    i32.const 1 call $read global.get $seed ref.eq)
  (func (export "reset") (result i32 i32 i32)
    call $reset
    i32.const 0 call $read ref.is_null
    i32.const 1 call $read call $signed
    i32.const 4 call $read global.get $array ref.eq))
(assert_return (invoke "initial")
  (i32.const 0) (i32.const 0) (i32.const 1) (i32.const -7) (i32.const 1) (i32.const 0))
(assert_return (invoke "copy") (i32.const 1) (i32.const 1) (i32.const 42))
(assert_return (invoke "grow") (i32.const 4) (i32.const 1))
(assert_return (invoke "fill") (i32.const 1) (i32.const 1))
(assert_return (invoke "reset") (i32.const 1) (i32.const -1) (i32.const 1))

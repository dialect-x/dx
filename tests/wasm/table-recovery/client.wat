(module
  (import "m" "cells" (table $cells 4 5 eqref))
  (table $fixed 1 (ref eq) (ref.i31 (i32.const 42)))
  (table $records 1 structref)
  (table $arrays 1 arrayref)
  (elem $values eqref (ref.null none) (ref.i31 (i32.const -1)))
  (func (export "read") (param i32) (result eqref) local.get 0 table.get $cells)
  (func (export "save") (param (ref struct) (ref array))
    i32.const 0 local.get 0 table.set $records
    i32.const 0 local.get 1 table.set $arrays
    i32.const 0 i32.const 0 i32.const 1 table.copy $cells $records
    i32.const 1 i32.const 0 i32.const 1 table.copy $cells $arrays
    i32.const 2 i32.const 0 i32.const 1 table.copy $cells $fixed)
  (func (export "grow") (param (ref array)) (result i32)
    local.get 0 i32.const 1 table.grow $cells)
  (func (export "fill") (param (ref struct))
    i32.const 0 local.get 0 i32.const 2 table.fill $cells)
  (func (export "reset") i32.const 0 i32.const 0 i32.const 2 table.init $cells $values))

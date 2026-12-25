(module
  (type $step (func (param i32) (result i32)))
  (import "host" "slots" (table $slots i64 3 5 funcref))
  (import "host" "base" (global $base i64))
  (export "view" (table $slots))
  (table $small 1 funcref)
  (func $twice (type $step) local.get 0 i32.const 2 i32.mul)
  (elem (table $slots) (global.get $base) func $twice)
  (elem $seed func $twice)
  (func (export "run") (param i64 i32) (result i32)
    local.get 1 local.get 0 return_call_indirect $slots (type $step))
  (func (export "grow") (param i64) (result i64)
    ref.null func local.get 0 table.grow $slots)
  (func (export "fill") (param i64 i64)
    local.get 0 i64.const 0 table.get $slots local.get 1 table.fill $slots)
  (func (export "init") (param i64)
    local.get 0 i32.const 0 i32.const 1 table.init $slots $seed)
  (func (export "copy") (param i64) (result i64)
    i32.const 0 i64.const 0 i32.const 1 table.copy $small $slots
    i64.const 2 i32.const 0 i32.const 1 table.copy $slots $small
    local.get 0 i64.const 1 i64.const 2 table.copy $slots $slots
    table.size $slots))

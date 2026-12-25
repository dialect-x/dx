(register "placed")
(module
  (type $f (func (result i32)))
  (import "placed" "hooks" (table $hooks 5 funcref))
  (func $read (param i32) (result i32)
    local.get 0 table.get $hooks ref.is_null
    if (result i32) i32.const -1 else local.get 0 call_indirect $hooks (type $f) end)
  (func (export "values") (result i32 i32 i32 i32 i32 i32)
    table.size $hooks
    i32.const 0 call $read i32.const 1 call $read i32.const 2 call $read
    i32.const 3 call $read i32.const 4 call $read))

(module
  (type $sig (func (result i32)))
  (type $hooks (array (ref $sig)))
  (type $box (struct (field (ref $hooks))))
  (table $t 2 (ref $box) (struct.new $box (array.new_fixed $hooks 1 (ref.func $read))))
  (elem (table $t) (i32.const 1) (ref $box)
    (struct.new $box (array.new_fixed $hooks 1 (ref.func $read))))
  (func $read (type $sig) table.size $t i32.const 40 i32.add)
  (func (export "run") (param i32) (result i32)
    local.get 0 table.get $t struct.get $box 0
    i32.const 0 array.get $hooks call_ref $sig))

(module
  (type $rows (array (mut eqref)))
  (table 1 i31ref)
  (elem $entries (ref i31) (ref.i31 (i32.const -9)))
  (func (export "read") (result eqref)
    i32.const 0 i32.const 1 array.new_elem $rows $entries
    i32.const 0 array.get $rows)
  (func (export "init") (result eqref) (local (ref $rows))
    i32.const 1 array.new_default $rows local.tee 0
    i32.const 0 i32.const 0 i32.const 1 array.init_elem $rows $entries
    local.get 0 i32.const 0 array.get $rows)
  (func (export "slot") (result i31ref)
    i32.const 0 i32.const 0 i32.const 1 table.init 0 $entries
    i32.const 0 table.get 0))

(module
  (type $rows (array (mut eqref)))
  (import "m" "seed" (global $seed (ref array)))
  (table 1 eqref)
  (elem $refs (ref array) (global.get $seed))
  (func (export "array") (result eqref)
    i32.const 0 i32.const 1 array.new_elem $rows $refs i32.const 0 array.get $rows)
  (func (export "slot") (result eqref)
    i32.const 0 i32.const 0 i32.const 1 table.init 0 $refs i32.const 0 table.get 0))

(module
  (type $f (func (result i32)))
  (type $k (cont $f))
  (global $absent nullcontref (ref.null nocont))
  (global $wide (export "wide") contref (global.get $absent))
  (global $typed (export "typed") (ref null $k) (ref.null $k))
  (global $erased (export "erased") contref (global.get $typed))
  (table $table (export "table") 1 contref)
  (func $work (type $f) i32.const 42)
  (elem declare func $work)
  (func $erase (param (ref $k)) (result (ref cont)) local.get 0)
  (func (export "read") (result i32)
    global.get $wide ref.is_null
    i32.const 0 table.get $table ref.is_null i32.add
    i32.const 0 ref.func $work cont.new $k call $erase table.set $table
    i32.const 0 table.get $table ref.is_null i32.sub))

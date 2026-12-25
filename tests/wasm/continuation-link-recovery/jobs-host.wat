(module
  (type $sig (func (param i32) (result i32)))
  (type $k (cont $sig))
  (table $items (export "items") 2 (ref null $k) (ref.null nocont))
  (table $saved 1 contref)
  (table $empty 1 nullcontref)
  (elem $reset (ref null $k) (ref.null $k))
  (func $work (type $sig) local.get 0 i32.const 1 i32.add)
  (elem declare func $work)
  (func $setup
    i32.const 0 ref.func $work cont.new $k table.set $items
    i32.const 1 i32.const 0 i32.const 1 table.copy $items $items
    i32.const 0 i32.const 0 i32.const 1 table.copy $saved $items)
  (func $run (export "run") (result i32)
    call $setup
    i32.const 41 i32.const 0 table.get $items resume $k
    i32.const 0 table.get $saved ref.is_null i32.add)
  (func (export "twice") (result i32)
    call $run drop
    i32.const 0 i32.const 1 table.get $items resume $k)
  (func (export "clear") (result i32)
    call $setup
    i32.const 0 i32.const 0 i32.const 1 table.init $items $reset
    i32.const 1 i32.const 0 i32.const 1 table.copy $items $empty
    i32.const 0 table.get $items ref.is_null i32.const 1 table.get $items ref.is_null i32.add))

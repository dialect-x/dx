(module
  (type $sig (func (param i32) (result i32)))
  (type $k (cont $sig))
  (import "host" "items" (table $items 2 (ref null $k)))
  (func $work (type $sig) local.get 0 i32.const 1 i32.add)
  (elem declare func $work)
  (elem (table $items) (i32.const 0) (ref null $k) (ref.null nocont))
  (func (export "linked") (result i32)
    i32.const 1 ref.func $work cont.new $k table.set $items
    i32.const 41 i32.const 1 table.get $items resume $k))

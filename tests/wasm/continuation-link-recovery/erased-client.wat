(module
  (type $f (func (result i32)))
  (type $k (cont $f))
  (import "host" "typed" (global $seed (ref null $k)))
  (table $slots 1 contref (global.get $seed))
  (global $saved contref (global.get $seed))
  (func (export "read") (result i32)
    global.get $saved ref.is_null
    i32.const 0 table.get $slots ref.is_null i32.add))

(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (import "host" "slot" (global $slot (mut (ref null $k))))
  (func $id (type $fn) local.get 0)
  (elem declare func $id)
  (func (export "run") (result i32)
    ref.func $id cont.new $k global.set $slot
    i32.const 42 global.get $slot resume $k))

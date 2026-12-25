(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (type $cb (func (param (ref null $k)) (result (ref null $k))))
  (import "host" "invoke" (func $invoke (param (ref $cb) (ref null $k)) (result (ref null $k))))
  (func $id (type $fn) local.get 0)
  (global $calls (mut i32) (i32.const 0))
  (func $keep (type $cb)
    global.get $calls i32.const 1 i32.add global.set $calls local.get 0)
  (elem declare func $id $keep)
  (func (export "run") (result i32)
    i32.const 41 ref.func $keep ref.func $id cont.new $k call $invoke resume $k
    global.get $calls i32.add)
  (func (export "absent") (result i32)
    i32.const 42 ref.func $keep ref.null $k call $invoke resume $k)
  (func (export "reuse") (result i32) (local $saved (ref $k))
    i32.const 42 ref.func $keep ref.func $id cont.new $k local.tee $saved call $invoke resume $k drop
    i32.const 1 local.get $saved resume $k))

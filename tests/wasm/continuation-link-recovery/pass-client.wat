(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (import "host" "pass" (func $pass (param (ref $k)) (result (ref null $k))))
  (func $id (type $fn) local.get 0)
  (elem declare func $id)
  (func (export "run") (result i32)
    i32.const 42 ref.func $id cont.new $k call $pass resume $k))

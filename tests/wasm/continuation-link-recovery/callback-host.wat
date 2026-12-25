(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (type $cb (func (param (ref null $k)) (result (ref null $k))))
  (func $keep (type $cb) local.get 0)
  (global $seed (ref $cb) (ref.func $keep))
  (global (export "callback") (ref $cb) (global.get $seed)))

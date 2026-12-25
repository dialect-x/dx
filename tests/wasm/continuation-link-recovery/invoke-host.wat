(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (type $cb (func (param (ref null $k)) (result (ref null $k))))
  (func (export "invoke") (param (ref $cb) (ref null $k)) (result (ref null $k))
    local.get 1 local.get 0 call_ref $cb))

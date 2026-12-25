(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (func (export "pass") (param (ref $k)) (result (ref null $k)) local.get 0))

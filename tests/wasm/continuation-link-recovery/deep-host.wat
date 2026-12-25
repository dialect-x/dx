(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (type $cb (func (param (ref null $k)) (result (ref null $k))))
  (type $deep (cont $cb))
  (type $nested (func (param (ref $deep)) (result i32)))
  (func (export "apply") (param (ref $nested) (ref $deep)) (result i32)
    local.get 1 local.get 0 call_ref $nested))

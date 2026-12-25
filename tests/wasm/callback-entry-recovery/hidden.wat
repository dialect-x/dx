(module
  (type $data (struct (field i32)))
  (type $inner (func (param (ref $data)) (result (ref null $inner))))
  (type $outer (func (result (ref null $inner))))
  (func (export "run") (param funcref) (result i32) local.get 0 ref.test (ref $outer)))

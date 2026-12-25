(module
  (type $t (func))
  (func $value (export "value") (type $t))
  (func (export "run") (param funcref) (result funcref funcref)
    ref.func $value local.get 0 br_on_cast 0 funcref (ref $t)
    drop ref.cast (ref $t) call_ref $t
    ref.func $value local.get 0))

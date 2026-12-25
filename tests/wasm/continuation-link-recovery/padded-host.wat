(module
  (rec (type $f (func (param (ref null $k))))
    (type $k (cont $f)) (type (func)))
  (func (export "receive") (param (ref $k)) ref.null $k local.get 0 resume $k))

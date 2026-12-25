(module
  (rec (type (struct (field (ref 1)))) (type (func (result externref))))
  (func (export "outside") (param (ref 0)) (result externref) ref.null extern))

(module
  (type $root (sub (struct)))
  (type $copy (sub (struct)))
  (type $mid (sub $copy (struct (field i32))))
  (type $leaf (sub final $mid (struct (field i32))))
  (func (export "keep") (param (ref $root)) (result (ref $root)) local.get 0)
  (func (export "up") (param (ref $leaf)) (result (ref $root)) local.get 0)
  (func (export "make") (result (ref $leaf)) struct.new_default $leaf))

(module
  (type $cell (struct (field i32)))
  (type $root (sub (struct (field (mut (ref null $cell))))))
  (type $leaf (sub final $root (struct (field (mut (ref $cell))))))
  (func (export "keep") (param (ref $leaf)) (result (ref $leaf)) local.get 0))

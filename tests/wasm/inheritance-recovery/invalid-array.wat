(module
  (type $items (array (mut i32)))
  (type $root (sub (struct (field (mut arrayref)))))
  (type $leaf (sub final $root (struct (field (mut (ref $items))))))
  (func (export "run") (param (ref $leaf))))

(module
  (type $root (sub (struct)))
  (type $data (sub final $root (struct (field exnref))))
  (type $mid (func (param (ref $data))))
  (type $outer (func (param (ref $mid))))
  (func (export "supply") (type $outer))
  (func (export "run") (param (ref $outer)) (result i32) i32.const 42))

(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (type $outside (func (param (ref $node)) (result i32)))
  (type $nested (func (result (ref $outside))))
  (func (export "run") (param (ref $outside)) (result i32) i32.const 0))

(module
  (type $point (struct (field i32)))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $point) (ref $node)) (result i32))))
  (func (export "test") (result i32) (local (ref null $node)) local.get 0 ref.is_null))

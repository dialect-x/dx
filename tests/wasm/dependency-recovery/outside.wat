(module
  (type $point (struct (field i32)))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $point) (ref $node)) (result i32))))
  (func (export "outside") (param (ref $point) (ref $node)) (result i32) i32.const 0))

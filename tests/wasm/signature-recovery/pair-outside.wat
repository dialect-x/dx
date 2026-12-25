(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (rec (type $other (struct (field (ref $read))))
    (type $read (func (param (ref $node) (ref $other)) (result i32))))
  (type $outside (func (param (ref $node) (ref $other)) (result i32)))
  (type $nested (func (result (ref $outside))))
  (func (export "run") (param (ref $outside)) (result i32) i32.const 0))

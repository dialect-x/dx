(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (rec (type $other (struct (field (ref $read))))
    (type $read (func (param (ref $node) (ref $other)) (result i32))))
  (func (export "read") (type $read) local.get 0 local.get 0 struct.get $node 0 call_ref $visit))

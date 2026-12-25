(module
  (type $point (struct (field i32)))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $point) (ref $node)) (result i32))))
  (type $copy (struct (field i64)))
  (rec (type $other (struct (field (ref $second))))
    (type $second (func (param (ref $copy) (ref $other)) (result i32))))
  (func (export "run") (param (ref $node)) (result i32) i32.const 42)
  (func (export "wrong") (param (ref $other)) (result i32) i32.const 43))

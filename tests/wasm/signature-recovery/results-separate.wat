(module
  (rec
    (type $node_i32 (struct (field i32) (field (ref $read_i32))))
    (type $read_i32 (func (param (ref $node_i32)) (result i32))))
  (type $outside (func (param (ref $node_i32)) (result i32)))
  (func (export "bad") (type $outside) i32.const 1)
  (func (export "wide") (param (ref $node_i32)) (result i64) i64.const 2))

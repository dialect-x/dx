(module
  (rec
    (type $node_single (struct (field (ref $cb_single))))
    (type $cb_single (func (param (ref $node_single) externref) (result i32))))
  (func (export "outside") (param (ref $node_single) externref) (result i32) i32.const 17))

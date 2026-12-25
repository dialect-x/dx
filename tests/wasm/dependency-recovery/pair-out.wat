(module
  (rec
    (type $node_pair (struct (field (ref $cb_pair))))
    (type $cb_pair (func (param (ref $node_pair) externref) (result externref i32))))
  (func (export "outside") (param (ref $node_pair) externref) (result externref i32) local.get 1 i32.const 23))

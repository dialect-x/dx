(module
  (rec
    (type $node_wide (struct (field (ref $cb_wide))))
    (type $cb_wide (func (param (ref $node_wide) externref) (result externref i64))))
  (func (export "outside") (param (ref $node_wide) externref) (result externref i64) local.get 1 i64.const 29))

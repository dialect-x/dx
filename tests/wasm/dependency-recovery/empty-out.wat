(module
  (rec
    (type $node_empty (struct (field (ref $cb_empty))))
    (type $cb_empty (func (param (ref $node_empty) externref) (result))))
  (func (export "outside") (param (ref $node_empty) externref) (result)))

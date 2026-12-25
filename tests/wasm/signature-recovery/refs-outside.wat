(module
  (rec
    (type $node_host (struct (field (ref $cb_host))))
    (type $cb_host (func (param (ref $node_host) externref) (result externref))))
  (func (export "keep") (param (ref $node_host) externref) (result externref) local.get 1))

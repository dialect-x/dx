(module
  (rec
    (type $node_both (struct (field i32) (field (ref $cb_both))))
    (type $cb_both (func (param (ref null $node_both))
      (result (ref null $node_both)))))
  (func (export "same") (param (ref null $node_both)) (result (ref null $node_both)) local.get 0)
  (func (export "distinct") (param (ref $node_both)) (result (ref null $node_both)) local.get 0))

(module
  (rec (type $node (sub (struct (field (ref $callback)))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (func (export "identity") (type $callback) local.get 0))

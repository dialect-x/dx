(module
  (rec (type $callback (func (param (ref $node)) (result (ref $node)))) (type $node (struct (field $visit (ref $callback)))))
  (func (export "identity") (type $callback) local.get 0))

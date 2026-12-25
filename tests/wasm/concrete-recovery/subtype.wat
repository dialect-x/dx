(module
  (rec (type $node (struct (field $visit (ref $callback)))) (type $callback (sub (func (param (ref $node)) (result (ref $node))))))
  (func (export "identity") (type $callback) local.get 0))

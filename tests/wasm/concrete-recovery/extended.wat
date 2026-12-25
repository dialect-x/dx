(module
  (rec (type $node (struct (field $visit (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))) (type (struct)))
  (func (export "identity") (type $callback) local.get 0))

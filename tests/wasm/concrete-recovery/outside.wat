(module
  (rec (type $node (struct (field $visit (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (func (export "identity") (param (ref $node)) (result (ref $node)) local.get 0))

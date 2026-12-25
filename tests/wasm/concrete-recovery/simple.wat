(module
  (rec (type $node (struct (field i32)))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (func (export "identity") (type $callback) local.get 0))

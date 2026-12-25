(module
  (rec (type $node (struct (field i32)
      (field $visit (mut (ref null $callback))) (field (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (func (export "identity") (type $callback) local.get 0)
  (func (export "read") (param (ref $node)) (result i32)
    local.get 0 struct.get $node 0))

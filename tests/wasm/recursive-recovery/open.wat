(module
  (rec (type $node (sub (struct (field (ref null $edges)))))
    (type $edges (array (mut (ref $node)))))
  (func (export "new") (result (ref $node)) struct.new_default $node)
  (func (export "wrap") (param (ref $node)) (result (ref $edges))
    local.get 0 i32.const 1 array.new $edges)
  (func (export "get") (param (ref $edges)) (result (ref $node))
    local.get 0 i32.const 0 array.get $edges))

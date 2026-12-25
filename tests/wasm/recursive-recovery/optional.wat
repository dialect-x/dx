(module
  (rec
    (type $node (struct (field (mut (ref null $edges)))))
    (type $edges (array (mut (ref null $node)))))
  (rec
    (type $copy (struct (field (mut (ref null $links)))))
    (type $links (array (mut (ref null $copy)))))
  (func (export "new") (result (ref $node)) struct.new_default $node)
  (func (export "edges") (param (ref $copy)) (result (ref $links))
    local.get 0 i32.const 2 array.new $edges)
  (func (export "set") (param (ref $edges) (ref null $copy))
    local.get 0 i32.const 1 local.get 1 array.set $links)
  (func (export "get") (param (ref $links)) (result (ref null $node))
    local.get 0 i32.const 1 array.get $edges)
  (func (export "attach") (param (ref $node) (ref $edges))
    local.get 0 local.get 1 struct.set $copy 0)
  (func (export "read") (param (ref $copy)) (result (ref null $links))
    local.get 0 struct.get $node 0)
  (func (export "cycle") (result i32) (local (ref $edges)) (local (ref $node))
    struct.new_default $copy local.tee 1 i32.const 1 array.new $edges local.set 0
    local.get 1 local.get 0 struct.set $node 0
    local.get 1 struct.get $copy 0 i32.const 0 array.get $links local.get 1 ref.eq))

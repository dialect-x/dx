(module
  (type $left (struct (field i32)))
  (type $right (struct (field i32)))
  (type $row (array (mut (ref null $left))))
  (type $node (struct (field (ref null $right)) (field (mut (ref null $row)))))
  (type $pair (struct (field (ref $left)) (field (ref $right))))
  (func (export "empty") (result i32)
    struct.new_default $node struct.get $node 1 ref.is_null)
  (func (export "same") (result i32) (local (ref $left)) (local (ref $pair))
    i32.const 42 struct.new $left local.tee 0 local.get 0 struct.new $pair local.set 1
    local.get 1 struct.get $pair 0 local.get 1 struct.get $pair 1 ref.eq)
  (func (export "distinct") (result i32)
    i32.const 42 struct.new $left i32.const 42 struct.new $right ref.eq)
  (func (export "read") (param i32) (result i32) (local (ref $node))
    struct.new_default $node local.tee 1
    local.get 0 struct.new $right i32.const 2 array.new $row struct.set $node 1
    local.get 1 struct.get $node 1 i32.const 1 array.get $row struct.get $left 0)
  (func (export "missing") (result i32)
    struct.new_default $node struct.get $node 0 struct.get $right 0))

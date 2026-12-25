(module
  (type $nodes (array (mut eqref)))
  (type $record (struct (field i32)))
  (func (export "mixed") (result i32) (local (ref $nodes))
    i32.const 5 struct.new $record ref.null i31 i32.const 1 ref.i31
    array.new_fixed $nodes 3 local.tee 0 i32.const 1 local.get 0 array.set $nodes
    local.get 0 local.get 0 i32.const 1 array.get $nodes ref.eq))

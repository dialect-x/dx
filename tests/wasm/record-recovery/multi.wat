(module (type $leaf (struct (field i32)))
  (func (export "run") (result (ref $leaf) i32) i32.const 42 struct.new $leaf i32.const -1))

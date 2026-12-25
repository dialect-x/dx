(module (rec (type (array (mut i32))) (type (struct)))
  (func (export "run") (result i32) i32.const 1 array.new_default 0 array.len))

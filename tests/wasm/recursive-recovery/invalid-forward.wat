(module
  (type (struct (field (ref null 1)))) (type (struct))
  (func (export "bad") (result i32) struct.new_default 0 ref.is_null))

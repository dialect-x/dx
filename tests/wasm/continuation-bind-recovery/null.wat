(module (type $fn (func (result i32))) (type $k (cont $fn))
  (func (export "null") (result i32) ref.null $fn cont.new $k drop i32.const 0))

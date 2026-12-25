(module
  (type $fn (func (param i32) (result i32)))
  (type $k (cont $fn))
  (global (export "slot") (mut (ref null $k)) (ref.null $k)))

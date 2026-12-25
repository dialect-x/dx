(module
  (type $point (struct (field i32)))
  (type $step (func (param (ref $point)) (result i32)))
  (type $k (cont $step))
  (global $absent (ref null $k) (ref.null $k))
  (global (export "slot") (mut (ref null $k)) (global.get $absent)))

(module
  (type $work (func (result i32)))
  (type $job (cont $work))
  (tag (export "spawn") (param (ref $job)) (result (ref null $job))))

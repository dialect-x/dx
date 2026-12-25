(module
  (type $work (func (result i32)))
  (rec (type $job (cont $work)) (type (func)))
  (import "host" "spawn" (tag $spawn (param (ref $job)) (result (ref null $job)))))

(module
  (rec (type $f (func (result i32))) (type (struct)))
  (rec (type $job (func (result i32))) (type (struct (field (ref $f)) (field (ref $job)))))
  (import "lib" "slot" (global $slot (ref $job)))
  (func (export "run") (result i32) global.get $slot call_ref $job))

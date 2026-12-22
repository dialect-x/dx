(module
  (type $t (func (result i64)))
  (import "expr" "value" (func $value (type $t)))
  ;; Exports the expression after the linker checks its exact i64 signature.
  (export "value" (func $value)))

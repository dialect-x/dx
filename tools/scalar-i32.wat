(module
  (type $t (func (result i32)))
  (import "expr" "value" (func $value (type $t)))
  ;; Exports the expression after the linker checks its exact i32 signature.
  (export "value" (func $value)))

(module
  ;; A dX boolean callback carries an i64 parameter marker beside the i32 result.
  (rec (type $t (func (result i32))) (type (func (param i64))))
  (import "expr" "value" (func $value (type $t)))
  ;; Exports the expression after the linker checks its exact bool signature.
  (export "value" (func $value)))

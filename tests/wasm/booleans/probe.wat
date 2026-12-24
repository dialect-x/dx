(module
  ;; Match the dX boolean signatures while preserving raw i32 arguments and results.
  (rec (type $flag (func (param i32) (result i32))) (type (func (param i32 i64))))
  (rec (type $unary (func (param i32) (result i32))) (type (func (param i64 i64))))
  (rec (type $binary (func (param i32 i32) (result i32))) (type (func (param i64 i64 i64))))
  (import "operators" "same" (func $same (type $binary)))
  (import "operators" "different" (func $different (type $binary)))
  (import "operators" "lazy" (func $lazy (type $unary)))
  (import "projected" "field" (func $field (type $unary)))
  (import "projected" "element" (func $element (type $flag)))
  ;; Compares raw boolean inputs for equality.
  (func (export "same") (param i32 i32) (result i32) local.get 0 local.get 1 call $same)
  ;; Compares raw boolean inputs for inequality.
  (func (export "different") (param i32 i32) (result i32) local.get 0 local.get 1 call $different)
  ;; Executes the short-circuit expression.
  (func (export "lazy") (param i32) (result i32) local.get 0 call $lazy)
  ;; Returns the projected field bits.
  (func (export "field") (param i32) (result i32) local.get 0 call $field)
  ;; Returns the projected array element bits.
  (func (export "element") (param i32) (result i32) local.get 0 call $element))

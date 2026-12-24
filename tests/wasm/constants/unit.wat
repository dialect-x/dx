(module
  ;; A dX unit export has a tagged result slot while a unit host import has no result.
  (rec (type $unit (func (result i32))) (type (func (param f32))))
  (import "tables" "update" (func $update (type $unit)))
  (import "segments" "apply-patches" (func $patch (type $unit)))
  ;; Applies the passive element segment.
  (func (export "update") call $update drop)
  ;; Applies both passive data segments.
  (func (export "patch") call $patch drop))

(module
  (rec (type $baseA (sub (struct)))
    (type $rowA (sub final $baseA (struct)))
    (type $firstA (func (param f64 i64)))
    (type $lastA (func (param f64 f32))))
  (rec (type $baseB (sub (struct)))
    (type $rowB (sub final $baseB (struct)))
    (type $firstB (func (param f64 i64)))
    (type $lastB (func (param f64 f32))))
  ;; extra
  (func $make (result (ref $baseA)) struct.new $rowA)
  (func (export "probe") (result i32) call $make ref.test (ref $rowB)
    ;; use
  ))

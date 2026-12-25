(module
  (rec (type $tagA (sub (struct (field i32))))
    (type $countA (func (result i32 i64))) (type (func (param f64 i64))))
  (rec (type $tagB (sub (struct (field i32))))
    (type $countB (func (result i32 i64))) (type (func (param f64 i64))))
  (rec (type $tagC (sub (struct (field i32))))
    (type $countC (func (result i32 f32))) (type (func (param f64 i64))))
  ;; extra
  (func $make (result (ref $tagA)) i32.const 1 struct.new $tagA)
  (func (export "probe") (result i32)
    call $make ref.test (ref $tagC) i32.const 1 i32.shl
    call $make ref.test (ref $tagB) i32.add
    ;; use
  ))

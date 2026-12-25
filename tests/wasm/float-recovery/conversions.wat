(module
  (func (export "bits32") (param i32) (result i32) local.get 0 f32.reinterpret_i32 i32.reinterpret_f32)
  (func (export "bits64") (param i64) (result i64) local.get 0 f64.reinterpret_i64 i64.reinterpret_f64)
  (func (export "narrow") (param f64) (result f32) local.get 0 f32.demote_f64)
  (func (export "widen") (param f32) (result f64) local.get 0 f64.promote_f32)
  (func (export "both") (param f64) (result f64) local.get 0 f32.demote_f64 f64.promote_f32))

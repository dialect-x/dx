(module
  (import "env" "sample" (func $sample (result f32 f64)))
  (func $read (export "read") (result f32 f64) call $sample)
  (func (export "tail") (result f32 f64) return_call $read)
  (func (export "mixed") (result f64 i32)
    f64.const -0 i32.const 42 return)
  (func (export "bits") (result i64 f32)
    f64.const -nan:0x42 i64.reinterpret_f64 f32.const -0)
  (func (export "pick") (param i32) (result f64 f32)
    local.get 0 if (result f64 f32)
      f64.const 1.25 f32.const -0
    else
      f64.const -0 f32.const 3.5
    end))

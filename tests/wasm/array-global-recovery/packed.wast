(register "subject")
(module
  (type $floats (array (mut f64)))
  (import "subject" "bits" (global arrayref))
  (func (export "values") (result i32 i64 i64)
    global.get 0 ref.as_non_null array.len
    global.get 0 ref.cast (ref $floats) i32.const 0 array.get $floats i64.reinterpret_f64
    global.get 0 ref.cast (ref $floats) i32.const 1 array.get $floats i64.reinterpret_f64))
(assert_return (invoke "values")
  (i32.const 2) (i64.const 0x8000000000000000) (i64.const 0x8000000000000000))

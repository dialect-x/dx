(module
  (func (export "example:limits/bounds@1.0.0#contains")
    (param $lower i32) (param $upper i32) (param $x i32) (result i32)
    (i32.and
      (i32.le_s (local.get $lower) (local.get $x))
      (i32.lt_s (local.get $x) (local.get $upper)))))

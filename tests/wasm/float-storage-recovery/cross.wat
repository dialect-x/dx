(module
  (memory 1) (memory $other i64 1)
  (func (export "copy") (param i64 i64) (result i64)
    local.get 0 local.get 1 f64.reinterpret_i64 f64.store $other offset=3 align=1
    i32.const 0 local.get 0 f64.load $other offset=3 align=1 f64.store
    i32.const 0 i64.load))

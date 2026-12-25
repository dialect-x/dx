(module
  (table (export "slots") i64 3 5 funcref)
  (func $next (param i32) (result i32) local.get 0 i32.const 1 i32.add)
  (elem (i64.const 0) $next))

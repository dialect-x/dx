(module $observer
  (memory 1)
  (global $n (mut i32) (i32.const 0))
  (func (export "observe") (param i32)
    (i32.store (i32.mul (global.get $n) (i32.const 4)) (local.get 0))
    (global.set $n (i32.add (global.get $n) (i32.const 1)))
    (if (i32.lt_s (local.get 0) (i32.const 0)) (then unreachable)))
  (func (export "visits") (result i32 i32 i32 i32 i32)
    global.get $n
    i32.const 0 i32.load
    i32.const 4 i32.load
    i32.const 8 i32.load
    i32.const 12 i32.load))
(register "host")
(module
  (import "host" "observe" (func $observe (param i32)))
  (global (export "unused") i32 (i32.const 0))
  (func (export "put") (param i32) local.get 0 call $observe)
  (func (export "sample") (param f32 f64) (result f64)
    local.get 0 f64.promote_f32 local.get 1 f64.add)
  (func (export "split") (param i64) (result i64 i32) local.get 0 local.get 0 i32.wrap_i64)
  (func (export "count") (param i32) (result i32)
    local.get 0 call $observe local.get 0 i32.const 1 i32.add))
(register "providers")

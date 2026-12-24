(module $host
  (global (export "seed") i32 (i32.const 41))
  (global (export "result") (mut i32) (i32.const 0))
  (global $seen (export "seen") (mut i32) (i32.const 0))
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "put") (param i32)
    local.get 0 global.set $seen
    global.get $calls i32.const 1 i32.add global.set $calls)
  (func (export "sample") (param f32) (result f64)
    local.get 0 f64.promote_f32 f64.const 0.25 f64.add)
  (func (export "split") (param i64) (result i64 i32)
    local.get 0 i64.const 1 i64.add
    local.get 0 i32.wrap_i64))
(register "h")

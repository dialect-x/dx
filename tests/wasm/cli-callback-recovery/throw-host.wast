(module $observer
  (tag (export "event") (param i32 i64))
  (tag $stop (export "stop") (param i32))
  (memory 1)
  (global $count (mut i32) (i32.const 0))
  (func $record (param i64)
    (i64.store (i32.mul (global.get $count) (i32.const 8)) (local.get 0))
    (global.set $count (i32.add (global.get $count) (i32.const 1))))
  (func (export "seen") (param i32) (result i32)
    local.get 0 i64.extend_i32_s call $record
    (if (i32.lt_s (local.get 0) (i32.const 0)) (then local.get 0 throw $stop))
    local.get 0)
  (func (export "wide") (param i64) (result i64)
    local.get 0 call $record local.get 0)
  (func (export "visits") (result i32 i64 i64 i64)
    global.get $count
    i32.const 0 i64.load
    i32.const 8 i64.load
    i32.const 16 i64.load
    i32.const 0 global.set $count
    i32.const 16 i64.const 0 i64.store))
(register "host")

(module
  (tag (export "signal") (param i32 i64))
  (global (export "total") (mut i64) (i64.const 0))
  (global $count (export "count") (mut i32) (i32.const 0))
  (global $seen (export "seen") (mut i64) (i64.const 0))
  (func (export "widen") (param i32) (result i64)
    local.get 0 i64.extend_i32_s i64.const 40 i64.shl)
  (func (export "note") (param i64)
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0 global.set $seen)
  (func (export "split") (param i32) (result i32 i64)
    local.get 0 local.get 0 i64.extend_i32_s i64.const 100 i64.add))
(register "host")

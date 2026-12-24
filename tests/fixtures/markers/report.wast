(module $sink
  (global $count (export "count") (mut i32) (i32.const 0))
  (global $value (export "value") (mut i32) (i32.const 0))
  (global $first (export "first") (mut i32) (i32.const 0))
  (func (export "report") (param i32)
    global.get $count i32.const 1 i32.add global.set $count
    global.get $value global.set $first
    local.get 0 global.set $value)
  (func (export "reset")
    i32.const 0 global.set $count
    i32.const 0 global.set $value))
(register "sink" $sink)

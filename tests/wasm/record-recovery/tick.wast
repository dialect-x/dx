(module $ticks
  (global $count (export "count") (mut i32) (i32.const 0))
  (func (export "reset") i32.const 0 global.set $count)
  (func (export "tick") (param i32) (result i32)
    global.get $count i32.const 1 i32.add global.set $count
    global.get $count local.get 0 i32.ne if unreachable end
    local.get 0 i32.const 40 i32.add))
(register "env")

(module $trace
  (global $count (export "count") (mut i32) (i32.const 0))
  (global $first (export "first") (mut i32) (i32.const 0))
  (global $second (export "second") (mut i32) (i32.const 0))
  (func (export "observe") (param i32) (result i32)
    global.get $count
    if local.get 0 global.set $second
    else local.get 0 global.set $first end
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0))
(register "env" $trace)

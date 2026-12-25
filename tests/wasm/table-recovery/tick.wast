(module $env
  (global $count (export "count") (mut i32) i32.const 0)
  (global $first (export "first") (mut i32) i32.const -1)
  (global $last (export "last") (mut i32) i32.const -1)
  (func (export "tick") (param i32) (result i32)
    global.get $count i32.eqz if local.get 0 global.set $first end
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0 global.set $last local.get 0)
  (func (export "reset") i32.const 0 global.set $count))
(register "env")

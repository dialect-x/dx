(module $host
  (global $starts (export "starts") (mut i32) (i32.const 0))
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (global $last (export "last") (mut i32) (i32.const 0))
  (func (export "倍") (param i32) (result i32) local.get 0 i32.const 2 i32.mul)
  (func (export "initialize")
    global.get $starts i32.const 1 i32.add global.set $starts)
  (func (export "record") (param i32)
    global.get $calls i32.const 1 i32.add global.set $calls
    local.get 0 global.set $last))
(register "host" $host)

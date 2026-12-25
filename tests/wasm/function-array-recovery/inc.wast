(module $env
  (global $calls (export "calls") (mut i32) i32.const 0)
  (global $last (export "last") (mut i32) i32.const 0)
  (func (export "inc") (param i32) (result i32)
    global.get $calls i32.const 1 i32.add global.set $calls
    local.get 0 global.set $last
    local.get 0 i32.const 1 i32.add))
(register "env")

(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (global $last (export "last") (mut i32) (i32.const 0))
  (func $record (export "record") (param i32)
    global.get $calls i32.const 1 i32.add global.set $calls
    local.get 0 global.set $last)
  (func (export "boot") i32.const 7 call $record))
(register "host" $host)

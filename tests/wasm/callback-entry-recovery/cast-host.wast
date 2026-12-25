(module $source
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (global $marks (export "marks") (mut i32) (i32.const 0))
  (global $value (export "value") (mut funcref) (ref.null func))
  (func (export "next") (result funcref)
    global.get $calls i32.const 1 i32.add global.set $calls
    global.get $value)
  (func (export "mark")
    global.get $marks i32.const 1 i32.add global.set $marks))
(register "host" $source)

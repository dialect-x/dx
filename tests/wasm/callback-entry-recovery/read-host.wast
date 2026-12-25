(module $reader
  (type $left (func (result i32)))
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (global $value (export "value") (mut (ref null $left)) (ref.null $left))
  (func (export "read") (result (ref null $left))
    global.get $calls i32.const 1 i32.add global.set $calls
    global.get $value ref.null $left global.set $value))
(register "host" $reader)

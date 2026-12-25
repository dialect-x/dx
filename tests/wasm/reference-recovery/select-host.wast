(module $host
  (type $record (struct))
  (type $items (array i32))
  (global (export "output") (ref eq) (array.new_default $items (i32.const 4)))
  (global (export "input") (ref eq) (array.new_default $items (i32.const 3)))
  (global $record-value (export "record") (ref struct) (struct.new $record))
  (global $array (export "array") (ref array) (array.new_default $items (i32.const 0)))
  (global $flag (mut i32) (i32.const 0))
  (global $empty (mut i32) (i32.const 0))
  (global $trace (export "trace") (mut i32) (i32.const 0))
  (func (export "reset") (param i32 i32)
    local.get 0 global.set $flag
    local.get 1 global.set $empty
    i32.const 0 global.set $trace)
  (func $visit (param i32)
    global.get $trace i32.const 10 i32.mul local.get 0 i32.add global.set $trace)
  (func (export "left") (result (ref struct))
    i32.const 1 call $visit global.get $record-value)
  (func (export "right") (result arrayref)
    i32.const 2 call $visit
    ref.null none global.get $array global.get $empty select (result arrayref))
  (func (export "flag") (result i32)
    i32.const 3 call $visit global.get $flag))
(register "m")

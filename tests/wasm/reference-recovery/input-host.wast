(module $host
  (global $first (mut externref) ref.null extern)
  (global $second (mut externref) ref.null extern)
  (global $flag (mut i32) i32.const 0)
  (global $trace (export "trace") (mut i32) i32.const 0)
  (func (export "reset") (param externref externref i32)
    local.get 0 global.set $first
    local.get 1 global.set $second
    local.get 2 global.set $flag
    i32.const 0 global.set $trace)
  (func $record (param i32)
    global.get $trace i32.const 10 i32.mul local.get 0 i32.add global.set $trace)
  (func (export "source") (result externref)
    global.get $trace i32.eqz
    i32.const 1 call $record
    if (result externref) global.get $first else global.get $second end)
  (func (export "flag") (result i32)
    i32.const 2 call $record global.get $flag))
(register "env")

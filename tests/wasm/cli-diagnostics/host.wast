;; Tracks each evaluation of the match input.
(module $host
  (global $value (mut anyref) (ref.null any))
  (global $count (mut i32) (i32.const 0))
  (func (export "next") (result anyref)
    global.get $count i32.const 1 i32.add global.set $count
    global.get $value)
  (func (export "calls") (result i32) global.get $count)
  (func $set (export "set") (param anyref)
    i32.const 0 global.set $count
    local.get 0 global.set $value)
  (func (export "integer") (param i32)
    local.get 0 ref.i31 call $set)
  (func (export "external") (param externref)
    local.get 0 any.convert_extern call $set))
(register "host")

;; The distinct objects have the same shape and no observable fields.
(module $host
  (type $handle (struct))
  (global (export "seed") (ref extern) (extern.convert_any (struct.new $handle)))
  (global (export "token") (ref extern) (extern.convert_any (struct.new $handle)))
  (table (export "shared") 2 4 externref)
  (global $last (mut externref) (ref.null extern))
  (global $calls (mut i32) (i32.const 0))
  (func (export "calls") (result i32) global.get $calls)
  (func (export "last") (result externref) global.get $last)
  (func $maybe (export "maybe") (param externref) (result externref)
    global.get $calls i32.const 1 i32.add global.set $calls
    local.get 0 global.set $last local.get 0)
  (func (export "echo") (param (ref extern)) (result (ref extern))
    local.get 0 call $maybe ref.as_non_null))
(register "host")

;; Record one digit per call to distinguish call order and count.
(module $env
  (global $value (mut externref) ref.null extern)
  (global $calls (mut i32) i32.const 0)
  (func (export "set") (param externref) local.get 0 global.set $value)
  (func (export "calls") (result i32) global.get $calls)
  (func (export "next") (param i32) (result externref)
    global.get $calls i32.const 10 i32.mul local.get 0 i32.add global.set $calls
    local.get 0 i32.const 1 i32.eq
    if (result externref) global.get $value else ref.null extern end))
(invoke $env "set" (ref.extern 19))
(register "env")
(module $library
  (rec (type $box (struct (field (ref $cb)))) (type $cb (func (result externref))))
  (type $plain (func (result externref)))
  (import "env" "next" (func $next (param i32) (result externref)))
  (func (export "read") (type $cb) i32.const 1 call $next)
  (func (export "plain") (type $plain) i32.const 2 call $next))
(register "library")

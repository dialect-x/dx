(register "api")
(module
  (rec
    (type $callback (func (result i32)))
    (type (func (param f32))))
  (type $procedure (func))
  (import "api" "callback" (func $get-callback (result (ref $callback))))
  (import "api" "procedure" (func $get-procedure (result (ref $procedure))))
  (func (export "native") call $get-procedure call_ref $procedure)
  (func (export "unit") (result i32) call $get-callback call_ref $callback))
(assert_return (invoke "native"))
(assert_return (get $host "calls") (i32.const 7))
(assert_return (invoke "unit") (i32.const 0))
(assert_return (get $host "calls") (i32.const 8))

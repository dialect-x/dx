(module $env@arity@
  (import "host" "tick" (func $tick (result i32)))
  (import "host" "read@arity@" (func $read @params@ (result i32)))
  @write@
  (export "read" (func $read))
  (export "tick" (func $tick)))

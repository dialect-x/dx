(register "host" $effect-host)
(module $env0
  (import "host" "tick" (func $tick (result i32)))
  (import "host" "read0" (func $read (result i32)))
  (export "read" (func $read))
  (export "tick" (func $tick)))
(module $env1
  (import "host" "tick" (func $tick (result i32)))
  (import "host" "read1" (func $read (param i32) (result i32)))
  (export "read" (func $read))
  (export "tick" (func $tick)))
(module $env2
  (import "host" "tick" (func $tick (result i32)))
  (import "host" "read2" (func $read (param i32 i32) (result i32)))
  (export "read" (func $read))
  (export "tick" (func $tick)))

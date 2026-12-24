(register "command")
(module
  (import "command" "memory" (memory 1))
  (import "command" "_start" (func $start))
  (import "wasi_snapshot_preview1" "readers" (table 4 funcref))
  (elem (i32.const 0) $args-size $args $env-size $env)
  (data $program "empty\00")
  (data $other "OTHER=value\00")
  (global $argc (mut i32) (i32.const 0))
  (global $envc (mut i32) (i32.const 0))
  (global $calls (mut i32) (i32.const 0))
  (func $record (param $bit i32)
    global.get $calls local.get $bit i32.and if unreachable end
    global.get $calls local.get $bit i32.or global.set $calls)
  (func $args-size (param i32 i32) (result i32)
    i32.const 1 call $record
    local.get 0 global.get $argc i32.store
    local.get 1 global.get $argc i32.const 6 i32.mul i32.store
    i32.const 0)
  (func $args (param i32 i32) (result i32)
    global.get $argc i32.eqz if unreachable end
    i32.const 2 call $record
    local.get 0 local.get 1 i32.store
    local.get 1 i32.const 0 i32.const 6 memory.init $program
    i32.const 0)
  (func $env-size (param i32 i32) (result i32)
    i32.const 4 call $record
    local.get 0 global.get $envc i32.store
    local.get 1 global.get $envc i32.const 12 i32.mul i32.store
    i32.const 0)
  (func $env (param i32 i32) (result i32)
    global.get $envc i32.eqz if unreachable end
    i32.const 8 call $record
    local.get 0 local.get 1 i32.store
    local.get 1 i32.const 0 i32.const 12 memory.init $other
    i32.const 0)
  (func (export "run") (param i32 i32) (result i32)
    local.get 0 global.set $argc
    local.get 1 global.set $envc
    i32.const 0 global.set $calls
    call $start
    global.get $calls))

;; Both size queries must run and only nonempty vectors may request data.
(assert_return (invoke "run" (i32.const 0) (i32.const 0)) (i32.const 5))
(assert_return (invoke "run" (i32.const 1) (i32.const 0)) (i32.const 7))
(assert_return (invoke "run" (i32.const 0) (i32.const 1)) (i32.const 13))
(assert_return (invoke "run" (i32.const 1) (i32.const 1)) (i32.const 15))

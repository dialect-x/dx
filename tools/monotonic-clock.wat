(module
  (import "wasi_snapshot_preview1" "clock_time_get" (func $read (param i32 i64 i32) (result i32)))
  ;; Gives Preview 1 a destination for the timestamp separate from guest memory.
  (memory (export "memory") 1 1)
  ;; Reads CLOCK_MONOTONIC with nanosecond precision and traps on a host error.
  (func (export "now") (result i64)
    (if (call $read (i32.const 1) (i64.const 1) (i32.const 0)) (then unreachable))
    (i64.load (i32.const 0))))

(register "subject")
(module
  (import "host" "event" (tag $event (param i32 i64)))
  (import "host" "stop" (tag $stop (param i32)))
  (import "subject" "local" (tag $local (param i64)))
  (import "subject" "emit" (func $emit (param i32 i64) (result i32)))
  (import "subject" "discard" (func $discard (param i32)))
  (import "subject" "maybe" (func $maybe (param i32 i64) (result i32)))
  (func (export "payload") (result i32 i64)
    block (result i32 i64)
      try_table (catch $event 0) i32.const 41 i64.const 9007199254740993 call $emit drop end
      unreachable
    end)
  (func (export "failed") (result i32)
    block (result i32)
      try_table (catch $stop 0) i32.const -1 i64.const 9007199254740993 call $emit drop end
      unreachable
    end)
  (func (export "discarded") (result i64)
    block (result i64)
      try_table (catch $local 0) i32.const 2 call $discard end
      unreachable
    end)
  (func (export "conditional") (result i64)
    block (result i64)
      try_table (catch $local 0) i32.const 1 i64.const 9007199254740993 call $maybe drop end
      unreachable
    end))
(assert_return (invoke "payload") (i32.const 41) (i64.const 9007199254740993))
(assert_return (invoke $observer "visits") (i32.const 3) (i64.const 7) (i64.const 41) (i64.const 9007199254740993))
(assert_return (invoke "failed") (i32.const -1))
(assert_return (invoke $observer "visits") (i32.const 2) (i64.const 7) (i64.const -1) (i64.const 0))
(assert_trap (invoke $subject "discard" (i32.const 0)) "integer divide by zero")
(assert_return (invoke "discarded") (i64.const 5))
(assert_return (invoke $subject "maybe" (i32.const 0) (i64.const 9007199254740993)) (i32.const 42))
(assert_return (invoke "conditional") (i64.const 9007199254740993))

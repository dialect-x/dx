(module
  (import "first" "again" (tag $alias (param i32 f32 i64 f64)))
  (func (export "fire")
    i32.const 42 f32.const 1.5 i64.const 9007199254740993 f64.const -0 throw $alias))
(register "sender")
(module
  (import "sender" "fire" (func $fire))
  (import "first" "local" (tag $local (param i32 f32 i64 f64)))
  (import "second" "local" (tag $other (param i32 f32 i64 f64)))
  (import "first" "notify" (tag $first (param i64)))
  (import "second" "notify" (tag $second (param i64)))
  (import "events" "notify" (tag $host (param i64)))
  (func (export "payload") (result i32 f32 i64 f64)
    block (result i32 f32 i64 f64)
      block (result i32 f32 i64 f64)
        block (result i64)
          try_table (catch $first 0) (catch $other 1) (catch $local 2) call $fire end
          unreachable
        end
        unreachable
      end
      unreachable
    end)
  (func (export "notify") (result i64)
    block (result i64)
      try_table (catch $second 0) i64.const 123 throw $first end
      unreachable
    end)
  (func (export "host") (result i64)
    block (result i64)
      try_table (catch $host 0) i64.const 456 throw $second end
      unreachable
    end))
(assert_return (invoke "payload") (i32.const 42) (f32.const 1.5) (i64.const 9007199254740993) (f64.const -0))
(assert_return (invoke "notify") (i64.const 123))
(assert_return (invoke "host") (i64.const 456))

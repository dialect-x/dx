(register "local")
(module
  (type $step (func (param i32) (result i32)))
  (import "env" "tag" (tag $foreign))
  (import "local" "heap" (memory $heap 1 2))
  (import "local" "callbacks" (table $callbacks 1 2 funcref))
  (import "local" "problem" (tag $problem (param i32 i64)))
  (func (export "grow") (result i32 i32 i32 i32 i32)
    i32.const 1 memory.grow $heap
    i32.const 1 memory.grow $heap
    i32.const 41 i32.const 0 call_indirect $callbacks (type $step)
    ref.null func i32.const 1 table.grow $callbacks
    ref.null func i32.const 1 table.grow $callbacks)
  (func (export "payload") (result i32 i64)
    (block $right (result i32 i64)
      (block $wrong
        (try_table (catch $foreign $wrong) (catch $problem $right)
          i32.const -42 i64.const 9007199254740993 throw $problem))
      unreachable)))
(assert_return (invoke "grow")
  (i32.const 1) (i32.const -1) (i32.const 42) (i32.const 1) (i32.const -1))
(assert_return (invoke "payload") (i32.const -42) (i64.const 9007199254740993))

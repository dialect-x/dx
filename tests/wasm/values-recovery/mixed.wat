(module
  (import "host" "observe" (func $observe))
  (func $pair (result i32 i64) call $observe i32.const -17 i64.const 9007199254740993)
  (func (export "direct") (result i32 i64) call $pair)
  (func (export "tail") (result i32 i64) return_call $pair)
  (func (export "reversed") (result i64 i32)
    (local $wide i64)
    call $pair local.set $wide drop local.get $wide i32.const 19))

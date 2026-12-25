(module
  (import "protocol" "pause" (tag $pause))
  (export "pause" (tag $pause))
  (tag $ask (export "ask") (param i32 i64) (result i64))
  (global $counter (mut i32) (i32.const 0))
  (func $next (result i32)
    global.get $counter i32.const 1 i32.add global.set $counter global.get $counter)
  (func (export "work") (result i32)
    call $next i32.const 4 i32.mul
    call $next i32.const 1 i32.sub i64.extend_i32_s
    suspend $ask i32.wrap_i64 i32.const 1 i32.add)
  (func (export "wait") (result i32) suspend $pause i32.const 41)
  (func (export "discard") (result i32)
    i32.const 4 i64.const 1 suspend $ask drop i32.const 0))

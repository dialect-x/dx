(module
  (tag $ask (export "ask") (param i32) (result i64 f32 i32))
  (func (export "work") (result i32) (local $last i32)
    i32.const 44 suspend $ask local.set $last drop
    i32.wrap_i64 local.get $last i32.sub))

(register "subject")
(assert_return (invoke "bits") (i64.const 0x7ff8123456789abc))
(module
  (type $inner (struct (field i32) (field f32) (field f64)))
  (type $outer (struct (field (ref $inner)) (field (ref $inner))))
  (import "subject" "pair" (global $pair (ref $outer)))
  (func (export "fields") (result i32 i32 i32 i32 i64)
    global.get $pair struct.get $outer 0 struct.get $inner 0
    global.get $pair struct.get $outer 0 struct.get $inner 1 i32.reinterpret_f32
    global.get $pair struct.get $outer 1 struct.get $inner 0
    global.get $pair struct.get $outer 1 struct.get $inner 1 i32.reinterpret_f32
    global.get $pair struct.get $outer 1 struct.get $inner 2 i64.reinterpret_f64))
(assert_return (invoke "fields")
  (i32.const 42) (i32.const 0x80000000) (i32.const 0) (i32.const 0) (i64.const 0))

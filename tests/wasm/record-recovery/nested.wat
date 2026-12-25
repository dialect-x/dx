(module
  (type $inner (struct (field i32) (field f32) (field f64)))
  (type $outer (struct (field (ref $inner)) (field (ref $inner))))
  (global $pair (export "pair") (ref $outer)
    i32.const 42 f32.const -0 f64.const nan:0x8123456789abc struct.new $inner
    struct.new_default $inner struct.new $outer)
  (func (export "run") (result i32)
    global.get $pair struct.get $outer 0 struct.get $inner 0
    global.get $pair struct.get $outer 1 struct.get $inner 0 i32.add)
  (func (export "bits") (result i64)
    global.get $pair struct.get $outer 0 struct.get $inner 2 i64.reinterpret_f64))

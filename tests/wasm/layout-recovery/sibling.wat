(module
  (rec (type $base (sub (struct))) (type (func (param f64 i64))))
  (rec
    (type $keyA (struct (field i32)))
    (type $nodeA (sub final $base (struct (field (ref $keyA)))))
    (type (func (param f64 f32))))
  (rec
    (type $keyB (struct (field i32)))
    (type $nodeB (sub final $base (struct (field (ref $keyB)))))
    (type (func (param f64 f32))))
  (rec
    (type $keyC (struct (field i32)))
    (type $nodeC (sub final $base (struct (field (ref $keyC)))))
    (type (func (param f64 f64))))
  (func $make (param i32) (result (ref $base))
    local.get 0 struct.new $keyA struct.new $nodeA)
  (func (export "read") (param i32) (result i32)
    local.get 0 call $make ref.cast (ref $nodeB) struct.get $nodeA 0 struct.get $keyB 0)
  (func (export "other") (result i32)
    i32.const 1 call $make ref.test (ref $nodeC)))

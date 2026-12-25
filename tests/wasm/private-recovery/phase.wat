(module
  (rec (type $phase (sub (struct (field i32))))
    (type $a (sub final $phase (struct (field i32))))
    (type $b (sub final $phase (struct (field i32))))
    (type (func (param f64 i64))) (type (func (param f64 f64))))
  (rec (type $cell (struct (field (mut (ref $phase))))) (type (func (param f64 f32))))
  (func $read (param (ref $cell)) (result (ref $phase)) local.get 0 struct.get $cell 0)
  (func (export "probe") (result i32)
    (local (ref $cell))
    i32.const 1 struct.new $a struct.new $cell local.tee 0 call $read ref.test (ref $b)
    local.get 0 i32.const 2 struct.new $b struct.set $cell 0
    local.get 0 call $read ref.test (ref $b) i32.add)
  ;; extra
)

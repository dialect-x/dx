(module
  (type $bytes (array (mut i8)))
  (rec (type $box (sub (struct (field (mut (ref $bytes))))))
    (type $sub (sub final $box (struct (field (mut (ref $bytes))))))
    (type (func (param f64 i64))) (type (func (param f64 f64))))
  (func $make (param (ref $bytes)) (result (ref $box)) local.get 0 struct.new $sub)
  (func (export "probe") (result i32)
    (local (ref $bytes) (ref $box))
    i32.const 7 array.new_fixed $bytes 1 local.tee 0 call $make local.tee 1
    ref.cast (ref $sub) i32.const 255 array.new_fixed $bytes 1 struct.set $sub 0
    local.get 0 i32.const 0 i32.const 42 array.set $bytes
    local.get 1 struct.get $box 0 i32.const 0 array.get_u $bytes)
  ;; extra
)

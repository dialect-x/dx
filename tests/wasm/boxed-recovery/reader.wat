(module
  (rec (type (sub (struct (field i32))))
    (type (sub final 0 (struct (field i32 i32))))
    (type (func (param f64 i64))))
  (func (export "read") (param anyref) (result i32)
    local.get 0 ref.cast (ref 1) struct.get 1 1))

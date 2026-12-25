(module
  (rec (type (sub (struct (field i32))))
    (type (sub final 0 (struct (field i32 i32))))
    (type (func (param f64 i64))))
  (func (export "make") (result (ref 1)) i32.const 1 i32.const 42 struct.new 1))

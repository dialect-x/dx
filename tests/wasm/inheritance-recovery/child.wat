(module
  (type $base (sub (struct (field i32))))
  (type $child (sub final $base (struct (field i32) (field i64))))
  (func (export "make") (result (ref $child)) i32.const 37 i64.const 0 struct.new $child))

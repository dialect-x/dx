(module
  (type $open (sub (struct (field i32))))
  (type $fixed (struct (field i32)))
  (type $again (sub (struct (field i32))))
  (func (export "make") (param i32) (result (ref $open)) local.get 0 struct.new $open)
  (func (export "read") (param (ref $again)) (result i32) local.get 0 struct.get $again 0)
  (func (export "fixed") (param i32) (result (ref $fixed)) local.get 0 struct.new $fixed)
  (func (export "get") (param (ref $fixed)) (result i32) local.get 0 struct.get $fixed 0))

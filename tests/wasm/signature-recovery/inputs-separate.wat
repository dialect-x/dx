(module
  (rec
    (type $node_wide (struct (field i32) (field (ref $cb_wide))))
    (type $cb_wide (func (param (ref $node_wide) i32 i64) (result i32))))
  (type $outside (func (param (ref $node_wide) i32 i64) (result i32)))
  (func (export "bad") (type $outside) i32.const 1)
  (func (export "swapped") (param (ref $node_wide) i64 i32) (result i32) local.get 2))

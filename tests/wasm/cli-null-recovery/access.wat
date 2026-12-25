(module
  (import "m" "slots" (table 2 3 externref))
  (func (export "read") (param i32) (result externref) local.get 0 table.get 0)
  (func (export "write") (param externref) i32.const 1 local.get 0 table.set 0))

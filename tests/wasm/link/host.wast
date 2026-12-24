(module
  (global (export "seed") i32 (i32.const 0))
  (memory (export "heap") 0)
  (table (export "slots") 0 funcref)
  (tag (export "signal"))
  (func (export "dead") (result i32) unreachable)
  (func (export "read") (result i32) i32.const 1)
  (func (export "rea2") (result i32) i32.const 2))
(register "h")

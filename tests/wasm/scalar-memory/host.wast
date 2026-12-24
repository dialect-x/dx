(module $host
  (memory (export "heap") 1)
  (func (export "fill") (param i32 i32)
    (memory.fill (local.get 0) (i32.const 85) (local.get 1)))
  (func (export "bits1") (param i32) (result i64) (i64.load8_u (local.get 0)))
  (func (export "bits2") (param i32) (result i64) (i64.load16_u (local.get 0)))
  (func (export "bits4") (param i32) (result i64) (i64.load32_u (local.get 0)))
  (func (export "bits8") (param i32) (result i64) (i64.load (local.get 0))))
(register "host")

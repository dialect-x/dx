(module
  (type $split (func (result i32 i64)))
  (import "host" "split" (func $split (type $split)))
  (table (export "slots") 1 (ref null $split))
  (elem (i32.const 0) (ref $split) (ref.func $split))
  (func (export "read") (result i32 i64) i32.const 0 table.get call_ref $split))

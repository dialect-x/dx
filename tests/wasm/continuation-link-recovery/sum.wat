(module
  (type $f (func (result i32 i64)))
  (type $k (cont $f))
  (table $jobs 1 (ref null $k))
  (func $work (type $f) i32.const 40 i64.const 2)
  (elem declare func $work)
  (func (export "sum") (result i32)
    i32.const 0 ref.func $work cont.new $k table.set $jobs
    i32.const 0 table.get $jobs resume $k
    i32.wrap_i64 i32.add))

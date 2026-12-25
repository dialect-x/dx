(module
  (type $step (func (param i64) (result i32)))
  (type $k (cont $step))
  (rec (type $node (struct (field (ref $visit))))
       (type $visit (func (param (ref $node) (ref null $k)) (result (ref null $k)))))
  (func $keep (export "keep") (type $visit) local.get 1)
  (func $inc (type $step) local.get 0 i32.wrap_i64 i32.const 1 i32.add)
  (elem declare func $keep $inc)
  (func (export "run") (result i32)
    i64.const 41
    ref.func $keep struct.new $node
    ref.func $inc cont.new $k
    ref.func $keep struct.new $node struct.get $node 0
    call_ref $visit resume $k)
  (func (export "absent") (result i32)
    ref.func $keep struct.new $node ref.null $k call $keep ref.is_null))

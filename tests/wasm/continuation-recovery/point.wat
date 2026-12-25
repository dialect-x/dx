(module
  (type $point (struct (field i32)))
  (type $step (func (param (ref $point)) (result i32)))
  (type $k (cont $step))
  (rec (type $node (struct (field (ref $visit))))
       (type $visit (func (param (ref $node) (ref $k)) (result (ref $k)))))
  (func $keep (export "keep") (type $visit) local.get 1)
  (func (export "id") (param (ref $node)) (result (ref $node)) local.get 0)
  (func $read (type $step) local.get 0 struct.get $point 0)
  (elem declare func $keep $read)
  (func (export "run") (result i32)
    i32.const 42 struct.new $point
    ref.func $keep struct.new $node
    ref.func $read cont.new $k
    ref.func $keep struct.new $node struct.get $node 0
    call_ref $visit resume $k))

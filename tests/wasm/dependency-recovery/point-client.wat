(module
  (type $point (struct (field i32)))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $point) (ref $node)) (result i32))))
  (import "lib" "run" (func $run (param (ref $node)) (result i32)))
  (func $read (type $visit) local.get 0 struct.get $point 0)
  (elem declare func $read)
  (func (export "check") (result i32) ref.func $read struct.new $node call $run))

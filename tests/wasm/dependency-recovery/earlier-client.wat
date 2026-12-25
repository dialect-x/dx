(module
  (rec (type $a (struct (field (ref null $b))))
    (type $b (sub (struct (field (ref null $a))))))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result (ref $b)))))
  (import "lib" "run" (func $run (param (ref $node)) (result i32)))
  (func $make (type $visit) struct.new_default $b)
  (elem declare func $make)
  (func (export "check") (result i32) ref.func $make struct.new $node call $run))

(module
  (type $data (array (mut i32)))
  (rec (type $node (struct (field (ref $cb))))
    (type $cb (func (param (ref $node)) (result (ref null $data)))))
  (import "lib" "use" (func $use (param (ref $node)) (result i32)))
  (func $make (type $cb) i32.const 42 i32.const 1 array.new $data)
  (elem declare func $make)
  (func (export "run") (result i32) ref.func $make struct.new $node call $use))

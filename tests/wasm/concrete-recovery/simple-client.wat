(module
  (rec (type $node (struct (field i32)))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (import "lib" "identity" (func $identity (type $callback)))
  (func (export "run") (result i32) i32.const 42 struct.new $node call $identity struct.get $node 0))

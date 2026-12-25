(module
  (rec (type $node (sub (struct (field (ref $callback)))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (import "lib" "identity" (func $identity (type $callback)))
  (elem declare func $identity)
  (func (export "run") (result i32) (local $item (ref $node))
    ref.func $identity struct.new $node local.tee $item
    local.get $item call $identity ref.eq))

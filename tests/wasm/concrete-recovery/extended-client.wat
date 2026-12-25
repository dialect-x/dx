(module
  (rec (type $node (struct (field $visit (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))) (type (struct)))
  (import "lib" "identity" (func $identity (type $callback)))
  (elem declare func $identity)
  (func (export "run") (result i32) (local $item (ref $node))
    ref.func $identity struct.new $node local.tee $item
    local.get $item struct.get $node $visit call_ref $callback
    local.get $item ref.eq))

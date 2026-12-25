(module
  (rec (type $node (struct (field i32)
      (field $visit (mut (ref null $callback))) (field (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (import "lib" "identity" (func $id (type $callback)))
  (import "lib" "read" (func $read (param (ref $node)) (result i32)))
  (elem declare func $id)
  (func (export "run") (result i32) (local $item (ref $node))
    i32.const 42 ref.null $callback ref.func $id struct.new $node local.tee $item
    ref.func $id struct.set $node $visit
    local.get $item local.get $item struct.get $node $visit call_ref $callback call $read))

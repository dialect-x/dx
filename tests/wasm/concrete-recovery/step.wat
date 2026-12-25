(module
  (rec (type $node (struct (field i32)
      (field $visit (mut (ref null $callback))) (field (ref $callback))))
    (type $callback (func (param (ref $node)) (result (ref $node)))))
  (import "lib" "apply" (func $apply (type $callback)))
  (global $calls (export "calls") (mut i32) i32.const 0)
  (func $step (type $callback)
    global.get $calls i32.const 1 i32.add global.set $calls local.get 0)
  (elem declare func $step)
  (func (export "run") (result i32)
    i32.const 42 ref.func $step ref.func $step struct.new $node
    call $apply struct.get $node 0)
  (func (export "missing") i32.const 0 ref.null $callback ref.func $step
    struct.new $node call $apply drop))

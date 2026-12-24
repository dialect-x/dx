(module
  @actual@
  @use@
  (import "direct" "direct" (func $direct (type $actual)))
  (import "client" "use" (func $use (type $use)))
  (elem declare func $direct)
  (func (export "direct") (result i32) (call $use (ref.func $direct))))

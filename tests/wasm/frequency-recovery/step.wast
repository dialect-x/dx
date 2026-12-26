(register "client")
(module
  (type $sig (func (param i32) (result i32)))
  (import "m" "step" (func $step (type $sig)))
  (import "client" "run" (func $run (param (ref $sig)) (result i32)))
  (elem declare func $step)
  (func (export "apply") (result i32) ref.func $step call $run))
(assert_return (invoke "apply") (i32.const 42))

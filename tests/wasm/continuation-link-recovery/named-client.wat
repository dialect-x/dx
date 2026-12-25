(module
  (type $input (func))
  (type $step (sub (func (param (ref $input)) (result i32))))
  (type $work (sub final $step (func (param (ref func)) (result i32))))
  (type $task (cont $step))
  (import "host" "make" (func $make (result (ref $task))))
  (func $arg (type $input))
  (elem declare func $arg)
  (func (export "run") (result i32) ref.func $arg call $make resume $task))

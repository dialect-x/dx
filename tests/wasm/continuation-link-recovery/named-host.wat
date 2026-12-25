(module
  (type $input (func))
  (type $step (sub (func (param (ref $input)) (result i32))))
  (type $work (sub final $step (func (param (ref func)) (result i32))))
  (type $task (cont $step))
  (func $answer (type $work) i32.const 42)
  (elem declare func $answer)
  (func (export "make") (result (ref $task)) ref.func $answer cont.new $task))

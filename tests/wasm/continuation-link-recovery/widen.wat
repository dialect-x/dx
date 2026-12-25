(module
  (type $input (func))
  (type $step (sub (func (param (ref $input)) (result i32))))
  (type $work (sub final $step (func (param (ref func)) (result i32))))
  (type $task (cont $step))
  (type $other (cont $work))
  (func (export "run") (param (ref $other)) (result (ref $task)) local.get 0))

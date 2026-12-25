(module
  (type $cell (struct (field i32)))
  (type $step (sub (func (param (ref $cell)))))
  (type $work (sub final $step (func (param anyref))))
  (type $task (cont $work))
  (type $queue (array (mut (ref null $task))))
  (import "host" "run" (func $run (param (ref $queue))))
  (export "run" (func $run)))

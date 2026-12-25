(module
  (rec (type $task (sub (cont $step)))
    (type $step (sub (func (param (ref null $task)) (result i32)))))
  (func (export "answer")
    (type $step) i32.const 42))

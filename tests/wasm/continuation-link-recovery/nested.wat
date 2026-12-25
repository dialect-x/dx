(module
  (rec (type $task (sub (cont $step)))
    (type $step (sub (func (param (ref null $task)) (result i32)))))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node) (ref $task)))))
  (func (export "run") (param (ref $node))))

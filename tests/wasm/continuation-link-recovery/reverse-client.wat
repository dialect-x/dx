(module
  (rec (type $task (sub (cont $step)))
    (type $step (sub (func (param (ref null $task)) (result i32)))))
  (import "host" "answer" (func $answer (type $step)))
  (elem declare func $answer)
  (func (export "run") (result i32)
    ref.null $task ref.func $answer cont.new $task resume $task))

(module
  (rec (type $bound (func (result (ref null $task))))
    (type $step (func (param i32) (result (ref null $task))))
    (type $task (cont $step)))
  (type $done (cont $bound))
  (type $start (cont $step))
  (import "host" "bind" (func $bind (param (ref $start)) (result (ref $done))))
  (global $visits (mut i32) i32.const 0)
  (func $work (type $step) local.get 0 global.set $visits ref.null $task)
  (elem declare func $work)
  (func (export "run") (result i32)
    ref.func $work cont.new $start call $bind resume $done
    ref.is_null global.get $visits i32.add))

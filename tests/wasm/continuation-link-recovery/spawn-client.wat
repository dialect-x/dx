(module
  (type $work (func (result i32)))
  (type $job (cont $work))
  (type $same (cont $work))
  (type $reply (func (param (ref null $job)) (result i32)))
  (type $saved (cont $reply))
  (import "host" "spawn" (tag $spawn (param (ref $job)) (result (ref null $job))))
  (func $answer (type $work) i32.const 40)
  (func $start (type $work)
    ref.func $answer cont.new $same suspend $spawn resume $job i32.const 2 i32.add)
  (elem declare func $start $answer)
  (func (export "run")
    (type $work)
    block $send (result (ref $job) (ref $saved))
      ref.func $start cont.new $job resume $job (on $spawn $send) return
    end
    resume $saved))

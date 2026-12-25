(module
  (rec
    (type $receive (func (param (ref null $job)) (result i32)))
    (type $receiver (cont $receive))
    (type $work (func (param i32) (result i32)))
    (type $job (cont $work)))
  (tag $yield (result i32))
  (func $take (type $receive)
    i32.const 40 local.get 0 resume $job i32.const 2 i32.add)
  (func $send (type $work)
    ref.func $take cont.new $receiver switch $receiver $yield)
  (elem declare func $send $take)
  (func (export "run") (result i32)
    i32.const 0 ref.func $send cont.new $job resume $job (on $yield switch)))

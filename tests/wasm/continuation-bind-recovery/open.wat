(module
  (type $work (func (param i32) (result i32)))
  (type $source (sub (cont $work)))
  (type $same (func (param i32) (result i32)))
  (type $again (sub (cont $same)))
  (type $reply (func (result i32)))
  (type $bound (sub (cont $reply)))
  (type $final (cont $reply))
  (tag $ask (param (ref null $source)) (result i32))
  (func $id (type $same) local.get 0)
  (func $suspend (type $reply) ref.null $again suspend $ask)
  (elem declare func $id $suspend)
  (func (export "run") (result i32)
    i32.const 42 ref.func $id cont.new $source cont.bind $source $again
    cont.bind $again $bound cont.bind $bound $final
    cont.bind $final $bound resume $bound)
  (func (export "pause") (result i32) (local (ref null $again))
    block $captured (result (ref null $again) (ref null $again))
      ref.func $suspend cont.new $bound resume $bound (on $ask $captured) return
    end
    local.set 0 drop i32.const 42 local.get 0 resume $again))

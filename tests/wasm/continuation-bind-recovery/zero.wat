(module
  (type $set (func (param i32))) (type $work (func))
  (type $source (cont $set)) (type $k (cont $work))
  (global $count (mut i32) (i32.const 0))
  (func $add (type $set) global.get $count local.get 0 i32.add global.set $count)
  (elem declare func $add)
  (func (export "run") (result i32) (local (ref null $k))
    i32.const 2 i32.const 40 ref.func $add cont.new $source cont.bind $source $k
    local.set 0 local.get 0 resume $k global.get $count i32.add)
  (func (export "missing") (result i32) ref.null $k resume $k i32.const 0)
  (func (export "empty") (result i32)
    ref.null $work cont.new $k drop i32.const 0))

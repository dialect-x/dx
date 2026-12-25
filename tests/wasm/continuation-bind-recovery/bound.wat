(module
  (type $unbound (func (param i32) (result i32)))
  (type $bound (func (result i32)))
  (type $source (cont $unbound)) (type $target (cont $bound))
  (func $identity (type $unbound) local.get 0)
  (elem declare func $identity)
  (func (export "run") (type $bound)
    i32.const 42 ref.func $identity cont.new $source cont.bind $source $target resume $target))

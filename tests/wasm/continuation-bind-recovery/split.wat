(module
  (type $sig (func (param i32) (result i32 i64)))
  (type $ready (func (result i32 i64)))
  (type $source (cont $sig)) (type $k (cont $ready))
  (global $calls (mut i32) (i32.const 0))
  (func $split (type $sig)
    global.get $calls i32.const 1 i32.add global.set $calls
    local.get 0 i64.const 2)
  (elem declare func $split)
  (func (export "run") (result i32)
    i32.const 39 ref.func $split cont.new $source cont.bind $source $k
    resume $k i32.wrap_i64 i32.add global.get $calls i32.add))

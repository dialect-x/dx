(module
  (type $f (func (param i32) (result i32)))
  (type $k (cont $f))
  (type $a (array (mut (ref null $k))))
  (func $work (type $f) local.get 0 i32.const 1 i32.add)
  (elem declare func $work)
  (func (export "run") (result i32)
    i32.const 41
    ref.func $work cont.new $k array.new_fixed $a 1
    i32.const 0 array.get $a resume $k))

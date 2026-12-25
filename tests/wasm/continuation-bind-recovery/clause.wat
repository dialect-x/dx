(module (type $fn (func (result i32))) (type $k (cont $fn))
  (tag $t (result i32))
  (func $s (type $fn) i32.const 42) (elem declare func $s)
  (func (export "run") (result i32) ref.func $s cont.new $k resume $k (on $t switch)))

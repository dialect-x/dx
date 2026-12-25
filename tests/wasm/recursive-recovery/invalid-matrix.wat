(module
  (type $x (array (mut i31ref))) (type $y (array (mut eqref)))
  (type $xs (array (mut (ref $x)))) (type $ys (array (mut (ref $y))))
  (func (export "bad") array.new_fixed $ys 0 i32.const 0 array.new_fixed $xs 0
    i32.const 0 i32.const 0 array.copy $ys $xs))

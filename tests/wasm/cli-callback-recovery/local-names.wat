(module (func (export "f") (result i32) (local i32) (local $x i32)
  i32.const 1 local.set 0 i32.const 2 local.set $x local.get 0 local.get $x i32.add))

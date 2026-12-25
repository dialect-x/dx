(module
  (type $point (struct (field $x (mut i32)) (field $y i32)))
  (type $alias (struct (field $left (mut i32)) (field $right i32)))
  (type $other (struct (field $x (mut i8)) (field $dup (@name "x") i32)
    (field $field1 i32) (field $bad (@name "bad name") i32) (field $"λ" i32)
    (field $true i32) (field $false i32) (field $null i32)))
  (func (export "cross") (param $amount i32) (result i32) (local (ref $point))
    i32.const 0 i32.const 2 struct.new $point local.tee 1
    local.get 0 struct.set $alias 0
    local.get 1 struct.get $point 0 local.get 1 struct.get $alias 1 i32.add)
  (func (export "packed") (result i32) (local (ref $other))
    struct.new_default $other local.tee 0 i32.const 255 struct.set $other 0
    local.get 0 struct.get_s $other 0))

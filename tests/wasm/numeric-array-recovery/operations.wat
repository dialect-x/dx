(module
  (type $a (array (mut i32)))
  (type $b (array (mut i32)))
  (import "env" "tick" (func $tick (param i32) (result i32)))
  (func (export "length") (param i32) (result i32)
    i32.const 7 call $tick local.get 0 call $tick array.new $a array.len)
  (func (export "read") (param i32) (result i32)
    i32.const 42 i32.const 3 array.new $a local.get 0 array.get $b)
  (func (export "zero") (result i32) i32.const 1 array.new_default $a i32.const 0 array.get $a)
  (func (export "empty") (result i32) array.new_fixed $b 0 array.len)
  (func (export "same") (result i32) (local (ref null $a))
    array.new_fixed $b 0 local.tee 0 local.get 0 ref.eq)
  (func (export "distinct") (result i32) array.new_fixed $a 0 array.new_fixed $b 0 ref.eq)
  (func (export "erase") (result arrayref) i32.const 2 array.new_default $a)
  (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
    i32.const 4 call $tick i32.const 5 call $tick i32.const 6 call $tick
    array.new_fixed $b 3 local.tee 1 local.set 2
    local.get 2 i32.const 0 array.get $a
    local.get 1 i32.const 0 local.get 0 array.set $b
    local.get 2 i32.const 0 array.get $a i32.sub)
  (func (export "move") (param i32) (result i32) (local (ref $a))
    i32.const 1 i32.const 2 i32.const 3 i32.const 4 array.new_fixed $a 4 local.set 1
    local.get 1 i32.const 1 i32.const 9 i32.const 2 array.fill $b
    local.get 1 i32.const 1 local.get 1 i32.const 0 i32.const 3 array.copy $b $a
    local.get 1 local.get 0 array.get $a)
  (func (export "nil") (result i32) ref.null $b i32.const 0 array.get $b)
  (func (export "nullLength") (result i32) ref.null $a array.len)
  (func (export "badWrite") array.new_fixed $a 0 i32.const 0 i32.const 8 call $tick array.set $a)
  (func (export "badFill") array.new_fixed $a 0 i32.const 1 i32.const 4 i32.const 0 array.fill $a)
  (func (export "badCopy") array.new_fixed $a 0 i32.const 0 array.new_fixed $b 0 i32.const 0 i32.const 1 array.copy $a $b))

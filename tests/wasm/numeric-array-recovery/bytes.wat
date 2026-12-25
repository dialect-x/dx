(module
  (type $a (array (mut i8)))
  (type $b (array (mut i8)))
  (type $words (array (mut i32)))
  (import "env" "tick" (func $tick (param i32) (result i32)))
  (data $seed "Dx!")
  (func (export "both") (param i32) (result i32 i32) (local (ref $a))
    local.get 0 i32.const 1 array.new $a local.tee 1 i32.const 0 array.get_s $a
    local.get 1 i32.const 0 array.get_u $b)
  (func (export "fixed") (param i32) (result i32)
    i32.const 511 call $tick i32.const -128 call $tick i32.const 256 call $tick
    array.new_fixed $a 3 local.get 0 array.get_u $b)
  (func (export "edit") (param i32) (result i32) (local (ref $a)) (local (ref null $b))
    i32.const 4 array.new_default $a local.tee 1 local.set 2
    local.get 1 i32.const 0 i32.const 257 array.set $b
    local.get 2 i32.const 1 i32.const -2 i32.const 2 array.fill $a
    local.get 1 i32.const 1 local.get 2 i32.const 0 i32.const 3 array.copy $a $b
    local.get 2 local.get 0 array.get_u $b)
  (func (export "readBefore") (result i32) (local (ref $b))
    i32.const 255 array.new_fixed $a 1 local.tee 0 i32.const 0 array.get_s $a
    local.get 0 i32.const 0 i32.const 3 array.set $b)
  (func (export "data") (param i32) (result i32) (local (ref $a))
    i32.const 1 i32.const 2 array.new_data $a $seed local.tee 1
    i32.const 1 i32.const 0 i32.const 1 array.init_data $b $seed
    local.get 1 local.get 0 array.get_u $a)
  (func (export "length") (result i32) array.new_fixed $b 0 array.len)
  (func (export "word") (result i32) i32.const 511 array.new_fixed $words 1 i32.const 0 array.get $words)
  (func (export "different") (result i32) array.new_fixed $a 0 array.new_fixed $b 0 ref.eq)
  (func (export "same") (result i32) (local (ref null $b))
    array.new_fixed $a 0 local.tee 0 local.get 0 ref.eq)
  (func (export "missing") (result i32) ref.null $b i32.const 0 array.get_s $b)
  (func (export "bad") array.new_fixed $a 0 i32.const 0 array.get_u $a drop))

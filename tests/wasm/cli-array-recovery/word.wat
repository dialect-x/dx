(module
  (type $a (array (mut i16)))
  (type $b (array (mut i16)))
  (type $bytes (array (mut i8)))
  (data $seed "\00\ff\ff\00\80")
  (func (export "make") (result (ref $a))
    i32.const 1 i32.const 2 array.new_data $a $seed)
  (func (export "init") (param (ref $a))
    local.get 0 i32.const 0 i32.const 3 i32.const 1 array.init_data $b $seed)
  (func (export "read") (param (ref $b) i32) (result i32 i32)
    local.get 0 local.get 1 array.get_s $a
    local.get 0 local.get 1 array.get_u $b)
  (func (export "edit") (param (ref $a)) (result (ref $a))
    (local $out (ref $b))
    i32.const 4 array.new_default $b local.tee $out
    i32.const 0 local.get 0 i32.const 0 i32.const 2 array.copy $b $a
    local.get $out i32.const 2 i32.const 65537 array.set $a
    local.get $out i32.const 3 i32.const -2 i32.const 1 array.fill $a
    local.get $out)
  (func (export "length") (result i32) i32.const 7 i32.const 3 array.new $a array.len)
  (func (export "fixed") (result (ref $a)) i32.const 65538 array.new_fixed $a 1)
  (func (export "byte") (result (ref $bytes)) i32.const 2 array.new_default $bytes))

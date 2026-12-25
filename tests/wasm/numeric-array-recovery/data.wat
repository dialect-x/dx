(module
  (type $words (array (mut i32)))
  (type $vectors (array (mut v128)))
  (data "unused")
  (data $seed "xabcdefghijklmnop")
  (func (export "word") (param i32) (result i32)
    local.get 0 i32.const 1 array.new_data $words $seed i32.const 0 array.get $words)
  (func (export "vector") (param i32) (result i32)
    local.get 0 i32.const 1 array.new_data $vectors $seed i32.const 0 array.get $vectors
    i32x4.extract_lane 3)
  (func (export "init") (param i32 i32) (result i32) (local (ref $vectors))
    i32.const 2 array.new_default $vectors local.tee 2
    local.get 0 local.get 1 i32.const 1 array.init_data $vectors $seed
    local.get 2 i32.const 1 array.get $vectors i32x4.extract_lane 0)
  (func (export "empty") (param i32) (result i32)
    local.get 0 i32.const 0 array.new_data $words $seed array.len)
  (func (export "drop") data.drop $seed))

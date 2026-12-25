(module
  (type $small (struct (field (mut i8))))
  (type $same (struct (field (mut i8))))
  (type $large (struct (field (mut i16))))
  (type $word (struct (field (mut i32))))
  (type $pair (struct (field i8) (field i16)))
  (func (export "small") (param i32) (result (ref $small)) local.get 0 struct.new $small)
  (func (export "large") (param i32) (result (ref $large)) local.get 0 struct.new $large)
  (func (export "word") (param i32) (result (ref $word)) local.get 0 struct.new $word)
  (func (export "read8") (param (ref $small)) (result i32) local.get 0 struct.get_s $small 0)
  (func (export "read16") (param (ref $large)) (result i32) local.get 0 struct.get_u $large 0)
  (func (export "edit8") (param (ref $same) i32) (result i32 i32)
    local.get 0 local.get 1 struct.set $small 0
    local.get 0 struct.get_s $small 0 local.get 0 struct.get_u $same 0)
  (func (export "edit16") (param (ref $large) i32) (result i32 i32)
    local.get 0 local.get 1 struct.set $large 0
    local.get 0 struct.get_s $large 0 local.get 0 struct.get_u $large 0)
  (func (export "both") (param i32) (result i32 i32) (local (ref $pair))
    local.get 0 local.get 0 struct.new $pair local.tee 1 struct.get_s $pair 0
    local.get 1 struct.get_u $pair 1)
  (func (export "zero") (result i32) struct.new_default $pair struct.get_s $pair 1)
  (func (export "missing") (result i32) ref.null $small struct.get_u $small 0))

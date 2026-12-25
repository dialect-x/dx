(module
  (type $words (array (mut i32)))
  (type $box (struct (field (ref $words))))
  (func (export "make") (param i32) (result (ref $box))
    local.get 0 array.new_fixed $words 1 struct.new $box)
  (func (export "read") (param eqref) (result i32)
    local.get 0 ref.cast (ref $box) struct.get $box 0 i32.const 0 array.get $words)
  (func (export "write") (param (ref $box) i32)
    local.get 0 struct.get $box 0 i32.const 0 local.get 1 array.set $words))

(module
  (type $items (array (mut externref)))
  (type $box (struct (field (ref extern))))
  (global $saved (export "saved") (mut externref) (ref.null noextern))
  (func (export "optional") (param externref i32) (result externref)
    (local $value externref)
    local.get 1 if local.get 0 local.set $value end local.get $value)
  (func (export "save") (param (ref extern))
    local.get 0 struct.new $box struct.get $box 0
    array.new_fixed $items 1 i32.const 0 array.get $items global.set $saved)
  (func (export "read") (result (ref extern)) global.get $saved ref.as_non_null))

(module
  (type $slots (array (mut exnref)))
  (func (export "save") (param (ref exn)) (result exnref) (local (ref $slots))
    i32.const 1 array.new_default $slots local.tee 1
    i32.const 0 local.get 0 array.set $slots
    local.get 1 i32.const 0 array.get $slots))

(module
  (global $saved (mut (ref eq)) (ref.i31 (i32.const 0)))
  (func $get (result (ref eq)) global.get $saved)
  (func $set (param (ref eq)) local.get 0 global.set $saved)
  (func (export "swap") (param (ref eq)) (result (ref eq))
    call $get local.get 0 call $set))

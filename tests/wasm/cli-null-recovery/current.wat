(module
  (import "host" "current" (global $current (mut externref)))
  (func (export "pair") (param (ref extern)) (result externref (ref extern))
    global.get $current local.get 0))

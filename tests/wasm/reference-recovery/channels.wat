(module
  (import "m" "output" (global $out (ref eq)))
  (import "m" "input" (global $in (ref eq)))
  (func (export "channel") (param i32) (result (ref eq))
    global.get $out global.get $in local.get 0 select (result (ref eq))))

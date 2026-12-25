(module
  (type $step (func (param i32) (result i32)))
  (import "env" "seed" (global $seed funcref))
  (import "subject" "slot" (global $slot (mut funcref)))
  (func (export "read") (result i32)
    i32.const 41 global.get $slot ref.cast (ref $step) call_ref $step)
  (func (export "write") global.get $seed global.set $slot)
  (func (export "seed") (result i32)
    i32.const 41 global.get $seed ref.cast (ref $step) call_ref $step))

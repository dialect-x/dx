(module $cycle-host
  (global $events (export "events") (mut i32) (i32.const 0))
  (func (export "shared") (result i32) i32.const 17)
  (func (export "notify") (param i32)
    global.get $events i32.eqz
    if local.get 0 i32.const 1 i32.ne if unreachable end
    else
      global.get $events i32.const 1 i32.ne if unreachable end
      local.get 0 i32.const 7 i32.ne if unreachable end
    end
    global.get $events i32.const 1 i32.add global.set $events))
(register "host" $cycle-host)
;; COMMAND
(register "cycles" $cycles)
(module $callbacks
  (rec (type $count (func (param i32) (result i32))))
  (rec (type $send (func (param i32))) (type (func (param i64))))
  (type $notify (func (param i32)))
  (type $shared (func (result i32)))
  (import "cycles" "count" (global $alias (ref $count)))
  (import "cycles" "table" (table 1 funcref))
  (import "cycles" "send" (global $native funcref))
  (import "cycles" "notify" (global $imported funcref))
  (func (export "count") (result i32) i32.const 4 global.get $alias call_ref $count)
  (func (export "shared") (result i32) i32.const 0 call_indirect (type $shared))
  (func (export "send") i32.const 2 global.get $native ref.cast (ref $send) call_ref $send)
  (func (export "notify") i32.const 7 global.get $imported ref.cast (ref $notify) call_ref $notify))
(assert_return (invoke $callbacks "count") (i32.const 42))
(assert_return (invoke $callbacks "shared") (i32.const 17))
(assert_return (invoke $callbacks "send"))
(assert_return (invoke $callbacks "notify"))
(assert_return (get $cycle-host "events") (i32.const 2))

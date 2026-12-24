(module $capture-host
  (rec (type $notify (func (param i32))) (type (func (param i64))))
  (global $events (export "events") (mut i32) (i32.const 0))
  (func (export "trace") (param i32) (result i32)
    global.get $events i32.eqz
    if
      local.get 0 i32.const 1 i32.ne if unreachable end
      i32.const 1 global.set $events
    else
      global.get $events i32.const 2 i32.ne if unreachable end
      local.get 0 i32.const 41 i32.ne if unreachable end
      i32.const 3 global.set $events
    end
    local.get 0)
  (func (export "notify") (type $notify)
    global.get $events i32.const 1 i32.ne if unreachable end
    local.get 0 i32.const 1 i32.ne if unreachable end
    i32.const 2 global.set $events))
(register "host" $capture-host)
;; COMMAND
(assert_return (invoke $capture "twice" (i32.const 1)) (i32.const 42))
(assert_return (invoke $capture "twice" (i32.const 0)) (i32.const 38))
(assert_return (invoke $capture "shadow") (i32.const 42))
(assert_return (invoke $capture "dynamic" (i32.const 1)) (i32.const 41))
(assert_return (invoke $capture "dynamic" (i32.const 0)) (i32.const 42))
(assert_return (invoke $capture "captured" (i32.const 21)) (i32.const 42))
(assert_return (invoke $capture "effects") (i32.const 42))
(assert_return (get $capture-host "events") (i32.const 3))

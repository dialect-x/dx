(module $host
  (rec (type $flag (func (param i32))) (type (func (param i64))))
  (global $step (export "step") (mut i32) (i32.const 0))
  (func $advance global.get $step i32.const 1 i32.add global.set $step)
  (func (export "next") (param i32) (result i32)
    global.get $step i32.eqz
    if local.get 0 i32.const 1 i32.ne if unreachable end
    else
      global.get $step i32.const 3 i32.ne if unreachable end
      local.get 0 i32.const 2 i32.ne if unreachable end
    end
    call $advance local.get 0 i32.const 10 i32.add)
  (func (export "flag") (type $flag)
    global.get $step i32.const 2 i32.ne if unreachable end
    local.get 0 i32.const 1 i32.ne if unreachable end
    call $advance)
  (func (export "send") (param i32)
    global.get $step i32.const 1 i32.eq
    if local.get 0 i32.const 11 i32.ne if unreachable end
    else
      global.get $step i32.const 4 i32.lt_u if unreachable end
      global.get $step i32.const 8 i32.add local.get 0 i32.ne if unreachable end
    end
    call $advance))
(register "host" $host)

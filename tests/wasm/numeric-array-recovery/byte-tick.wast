(module $calls
  (global $count (export "count") (mut i32) i32.const 0)
  (func (export "tick") (param i32) (result i32)
    global.get $count i32.const 3 i32.rem_u
    local.get 0 i32.const 511 i32.eq
    if (result i32) i32.const 0
    else
      local.get 0 i32.const -128 i32.eq
      if (result i32) i32.const 1
      else
        local.get 0 i32.const 256 i32.ne if unreachable end
        i32.const 2
      end
    end
    i32.ne if unreachable end
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0))
(register "env")

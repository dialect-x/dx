(module $pair
  (type $s (struct))
  (global $a (mut structref) (ref.null none))
  (global $b (mut eqref) (ref.null none))
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "prepare") (param i32)
    i32.const 0 global.set $calls
    ref.null none global.set $a
    ref.null none global.set $b
    local.get 0 i32.const 2 i32.lt_u if
      struct.new $s global.set $a
      global.get $a global.set $b
      local.get 0 if struct.new $s global.set $b end
    else
      local.get 0 i32.const 3 i32.eq if i32.const 0 ref.i31 global.set $b end
    end)
  (func (export "left") (result structref)
    global.get $calls if unreachable end
    i32.const 1 global.set $calls global.get $a)
  (func (export "right") (result eqref)
    global.get $calls i32.const 1 i32.ne if unreachable end
    i32.const 2 global.set $calls global.get $b))
(register "m")

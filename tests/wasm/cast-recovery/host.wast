(module $host
  (type $s (struct))
  (type $a (array i32))
  (global $expected (export "expected") (mut eqref) (ref.null none))
  (global $trace (export "trace") (mut i32) (i32.const 0))
  (func $make (param i32) (result eqref)
    local.get 0 i32.eqz if ref.null none return end
    local.get 0 i32.const 1 i32.eq if i32.const 0 ref.i31 return end
    local.get 0 i32.const 2 i32.eq if i32.const -1073741824 ref.i31 return end
    local.get 0 i32.const 3 i32.eq if struct.new $s return end
    local.get 0 i32.const 4 i32.eq if i32.const 3 array.new_default $a return end
    unreachable)
  (func (export "input") (param i32) (result eqref)
    i32.const 0 global.set $trace
    local.get 0 call $make global.set $expected global.get $expected)
  (func (export "read") (param eqref) (result eqref)
    global.get $trace if unreachable end
    local.get 0 global.get $expected ref.eq i32.eqz if unreachable end
    i32.const 1 global.set $trace local.get 0)
  (func (export "done") (result i32)
    global.get $trace i32.const 1 i32.ne if unreachable end
    i32.const 12 global.set $trace i32.const 42))
(register "m")

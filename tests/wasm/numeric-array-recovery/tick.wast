(module $ticks
  (global $count (export "count") (mut i32) (i32.const 0))
  (memory 1)
  (data (i32.const 0) "\07\00\07\03\04\05\06\08")
  (func (export "tick") (param i32) (result i32)
    global.get $count i32.load8_u local.get 0 i32.ne if unreachable end
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0))
(register "env")

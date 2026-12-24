(module $host
  (rec
    (type $truth (func (result i32)))
    (type (func (param i64))))
  (rec
    (type $flags (func (result i32 i32)))
    (type (func (param i64 i32))))
  (global $events (export "events") (mut i32) (i32.const 0))
  (global $starts (export "starts") (mut i32) (i32.const 0))
  (global (export "seed") i32 (i32.const 0))
  (func (export "record") (param i32)
    local.get 0 i32.eqz if unreachable end
    local.get 0 i32.const 9 i32.gt_u if unreachable end
    global.get $events i32.const 10000 i32.ge_u if unreachable end
    global.get $events i32.const 10 i32.mul local.get 0 i32.add global.set $events)
  (func (export "init") global.get $starts i32.const 1 i32.add global.set $starts)
  (func (export "table") (result i32) i32.const 17)
  (func (export "saved") (result i32) i32.const 23)
  (func (export "truth") (type $truth) i32.const 9)
  (func (export "values") (result i32 i32) i32.const 3 i32.const 4)
  (func (export "flags") (type $flags) i32.const -1 i32.const 5)
  (func (export "echo") (param i32) (result i32) local.get 0))
(register "host" $host)

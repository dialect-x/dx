(module $host
  (rec (type $expected (func (param i32 i32) (result i32 i64))) (type (func (param i64 i32 i32 i32))))
  (global $count (mut i32) (i32.const 0))
  (func (export "calls") (result i32) (global.get $count))
  (func (export "pick") (type $expected)
    (if (i32.eqz (global.get $count))
      (then
        (if (i32.ne (local.get 0) (i32.const 1)) (then unreachable))
        (if (i32.ne (local.get 1) (i32.const 23)) (then unreachable)))
      (else
        (if (local.get 0) (then unreachable))
        (if (i32.ne (local.get 1) (i32.const 19)) (then unreachable))))
    (global.set $count (i32.add (global.get $count) (i32.const 1)))
    (local.get 1)
    (i64.const 9007199254740993)))
(register "p")

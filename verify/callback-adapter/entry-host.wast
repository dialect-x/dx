(module $entry-host
  (rec (type $sink (func (param i32))) (type (func (param i64))))
  ;; Start with a sentinel bit to retain the number and order of the following flags.
  (global $trace (mut i32) (i32.const 1))
  (func (export "observe") (type $sink)
    (if (i32.gt_u (local.get 0) (i32.const 1)) (then unreachable))
    (if (i32.ge_u (global.get $trace) (i32.const 16)) (then unreachable))
    (global.set $trace (i32.or (i32.shl (global.get $trace) (i32.const 1)) (local.get 0))))
  (func (export "take") (result i32)
    (global.get $trace)
    (global.set $trace (i32.const 1))))
(register "host")

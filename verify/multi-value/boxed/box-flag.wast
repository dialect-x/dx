(module
  (rec
    (type $flag (func (param i32) (result i64 i32)))
    (type (func (param i64 i32 i64))))
  (func (export "split") (type $flag)
    (if (i32.ne (local.get 0) (i32.const 1)) (then unreachable))
    (i64.const 9007199254740993)
    (i32.const -2147483648)))
(register "p")

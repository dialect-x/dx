(module
  (rec (type $flag (func (result i32))) (type (func (param i64))))
  (func (export "ready") (type $flag) (i32.const -7)))
(register "sensor")
@client@
(assert_return (invoke "read") (i32.const 1))
(assert_return (invoke "ready") (i32.const 1))

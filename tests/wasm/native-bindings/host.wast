(module $host
  (type $f (func (param i32) (result i32 i64 i32)))
  (global $count (export "count") (mut i32) (i32.const 0))
  (func (export "supply") (type $f)
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0 i32.eqz if unreachable end
    local.get 0 i64.const 11 i32.const 7))
(register "host" $host)
(assert_return (get $host "count") (i32.const 0))

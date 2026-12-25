  (func (export "nested") (type $empty) (local $k (ref null $two))
    i32.const 1 if ref.func $digits cont.new $two local.set $k end
    i32.const 4 i32.const 2 local.get $k resume $two)

  (func (export "scoped") (type $empty) (local $k (ref null $two))
    block (result i32)
      ref.func $digits cont.new $two local.set $k
      i32.const 4 i32.const 2 local.get $k resume $two
    end)

  (global $initial (ref null $two) (ref.null nocont))
  (global $slot (export "slot") (mut (ref null $two)) (global.get $initial))
  (func $save ref.func $digits cont.new $two global.set $slot)
  (func $load (result (ref null $two)) global.get $slot)
  (func (export "before") (type $empty)
    i32.const 4 i32.const 2 call $load resume $two)
  (func (export "after") (type $empty)
    call $save i32.const 4 i32.const 2 call $load resume $two)
  (func (export "overwrite") (type $empty)
    call $save i32.const 4 i32.const 2 global.get $slot
    ref.null $two global.set $slot resume $two)
  (func (export "again") (type $empty)
    call $save i32.const 4 i32.const 2 call $load resume $two drop
    i32.const 1 i32.const 2 global.get $slot resume $two)

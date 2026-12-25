(module
  (type $rows (array (mut i32)))
  (type $step (func (result (ref $rows))))
  (type $k (cont $step))
  (global $slot (export "slot") (mut (ref null $k)) (ref.null $k))
  (table $pending 1 (ref null $k) (ref.null $k))
  (func $make (type $step) i32.const 42 array.new_fixed $rows 1)
  (elem declare func $make)
  (func (export "run") (result i32)
    ref.func $make cont.new $k global.set $slot
    i32.const 0 global.get $slot table.set $pending i32.const 0 table.get $pending resume $k i32.const 0 array.get $rows))

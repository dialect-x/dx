(module
  (type $step (func (result i32)))
  (type $base (sub (cont $step)))
  (type $child (sub final $base (cont $step)))
  (import "host" "slot" (global $slot (mut (ref null $base))))
  (table 1 (ref null $base) (ref.null $child))
  (func $work (type $step) i32.const 42)
  (elem declare func $work)
  (func (export "run") (result i32)
    global.get $slot ref.is_null i32.const 0 table.get 0 ref.is_null i32.and
    if (result i32)
      ref.func $work cont.new $child global.set $slot
      global.get $slot resume $base
    else i32.const 0 end))

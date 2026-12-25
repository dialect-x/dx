(module
  (import "reader" "read" (func $read (param externref) (result i32)))
  (import "subject" "object" (global $object (ref extern)))
  (import "subject" "another" (global $another anyref))
  (import "subject" "slots" (table $slots 5 externref))
  (import "subject" "reset" (func $reset (result externref)))
  (import "fresh" "object" (global $fresh (ref extern)))
  (table $values 6 externref)
  (func $eq (param externref externref) (result i32)
    local.get 0 any.convert_extern ref.cast (ref eq)
    local.get 1 any.convert_extern ref.cast (ref eq)
    ref.eq)
  (func (export "capture") (result i32 i32 i32)
    ;; Read the active segments after both resets so unrelated table writes stay visible.
    i32.const 4 call $reset table.set $values
    i32.const 4 table.get $values call $reset call $eq
    i32.const 0 global.get $object table.set $values
    i32.const 1 global.get $another extern.convert_any table.set $values
    i32.const 2 i32.const 0 table.get $slots table.set $values
    i32.const 3 i32.const 2 table.get $slots table.set $values
    i32.const 5 global.get $fresh table.set $values
    i32.const 0 table.get $slots i32.const 1 table.get $slots call $eq
    i32.const 3 table.get $slots global.get $object call $eq)
  (func (export "read") (param i32) (result i32)
    local.get 0 table.get $values call $read)
  (func (export "same") (param i32 i32) (result i32)
    local.get 0 table.get $values local.get 1 table.get $values call $eq))
(assert_return (invoke "capture") (i32.const 1) (i32.const 1) (i32.const 1))

(module
  (import "m" "event" (tag $event (param i32)))
  (import "m" "slots" (table $slots 2 3 exnref))
  (type $entries (array (mut exnref)))
  (elem $empty exnref (ref.null noexn))
  (func (export "empty") (result i32)
    i32.const 0 i32.const 1 array.new_elem $entries $empty
    i32.const 0 array.get $entries ref.is_null)
  (func (export "copy") i32.const 1 i32.const 0 i32.const 1 table.copy $slots $slots)
  (func (export "clear") i32.const 0 i32.const 0 i32.const 1 table.init $slots $empty)
  (func (export "grow") (result i32) i32.const 1 table.get $slots i32.const 1 table.grow $slots)
  (func (export "read") (param i32) (result i32)
    (block $found (result i32)
      (block $other
        (try_table (catch $event $found) (catch_all $other)
          local.get 0 table.get $slots throw_ref)
        unreachable)
      i32.const -1)))

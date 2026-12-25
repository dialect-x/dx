(module
  (import "m" "event" (tag $event (param i32)))
  (table $slots (export "slots") 2 3 exnref (ref.null noexn))
  (elem (table $slots) (i32.const 1) exnref (ref.null exn))
  (func (export "save") (param i32)
    i32.const 0
    (block $caught (result exnref)
      (try_table (catch_all_ref $caught) local.get 0 throw $event)
      unreachable)
    table.set $slots))

(module
  (import "m" "event" (tag $event (param i32)))
  (rec (type $root (sub (struct (field (ref null $leaf)) (field (mut exnref)))))
       (type $leaf (sub final $root (struct (field (ref null $leaf)) (field (mut exnref)) (field exnref)))))
  (func (export "make") (result (ref $leaf)) struct.new_default $leaf)
  (func (export "save") (param (ref $root) i32)
    local.get 0
    (block $caught (result exnref)
      (try_table (catch_all_ref $caught) local.get 1 throw $event)
      unreachable)
    struct.set $root 1)
  (func (export "rethrow") (param (ref $leaf)) local.get 0 struct.get $leaf 1 throw_ref))

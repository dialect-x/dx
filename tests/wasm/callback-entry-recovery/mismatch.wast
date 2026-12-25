;; Both consumers must reject the other member of the recursive group.
(module
  (rec (type $left (func (result (ref $right)))) (type $right (func (result (ref $left)))))
  (import "provider" "right" (func $right (type $right)))
  (import "subject" "run" (func $whole (param (ref $left)) (result (ref $right))))
  (import "selected" "run" (func $selected (param (ref $left)) (result (ref $right))))
  (elem declare func $right)
  (func (export "wrong-whole")
    ref.func $right ref.cast (ref $left) call $whole drop)
  (func (export "wrong-selected")
    ref.func $right ref.cast (ref $left) call $selected drop))
(assert_trap (invoke "wrong-whole") "cast failure")
(assert_trap (invoke "wrong-selected") "cast failure")

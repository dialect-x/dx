(module
  (import "input" "seed" (global $seed i32))
  ;; Forwards the seed selected for this instantiation.
  (export "seed" (global $seed))
  (type $row (struct))
  (type $items (array i32))
  ;; Supplies a new row shared by the test and the module under test.
  (global (export "row") (ref struct) (struct.new $row))
  ;; Supplies a distinct array for the passive segment.
  (global (export "items") (ref array) (array.new_default $items (i32.const 2))))

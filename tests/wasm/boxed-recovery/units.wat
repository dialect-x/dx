(module
  (rec (type $words (array (mut i32))) (type (func (param i32))))
  (type $box (struct (field (ref $words))))
  (import "lib" "units" (func $values (result (ref $words))))
  (func (export "make") (param i32) (result (ref $box)) call $values struct.new $box))

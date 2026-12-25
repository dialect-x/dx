(module
  (rec (type $words (array (mut i32))) (type (func)))
  (type $box (struct (field (ref $words))))
  (import "lib" "flags" (func $values (result (ref $words))))
  (func (export "make") (param i32) (result (ref $box)) call $values struct.new $box))

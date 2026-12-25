(module
  (type $words (array (mut f32)))
  (type $box (struct (field (ref $words))))
  (import "lib" "floats" (func $values (result (ref $words))))
  (func (export "make") (param i32) (result (ref $box)) call $values struct.new $box))

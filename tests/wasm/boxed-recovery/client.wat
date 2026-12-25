(module
  (type $words (array (mut i32)))
  (type $box (struct (field (ref $words))))
  (import "lib" "make" (func (param i32) (result (ref $box))))
  (export "make" (func 0)))

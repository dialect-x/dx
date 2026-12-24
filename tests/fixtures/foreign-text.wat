(module
  (type $s (array (mut i16)))
  ;; Allocates unvalidated UTF-16 storage for foreign host values.
  (func (export "make") (param i32) (result (ref $s))
    (array.new_default $s (local.get 0)))
  ;; Stores one raw code unit, including an isolated surrogate.
  (func (export "put") (param (ref $s) i32 i32)
    (array.set $s (local.get 0) (local.get 1) (local.get 2))))

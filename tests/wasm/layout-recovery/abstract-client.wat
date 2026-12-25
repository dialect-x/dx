(module
  (rec (type $shape (struct (field i8))) (type $items (array eqref)))
  (type $root (sub (array anyref)))
  (type $child (sub final $root (array (ref eq))))
  (import "api" "make" (func $make (param i32) (result (ref $child))))
  (func (export "read") (param i32) (result anyref)
    local.get 0 call $make i32.const 0 array.get $root))

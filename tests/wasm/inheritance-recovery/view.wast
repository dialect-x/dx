(module
  (type $items (array (mut i32)))
  (type $root (sub (struct (field anyref))))
  (type $mid (sub $root (struct (field eqref))))
  (type $view (sub $mid (struct (field arrayref))))
  (type $leaf (sub final $view (struct (field (ref $items)))))
  (import "writer" "make" (func $new (result (ref $leaf))))
  (import "writer" "read" (func $read (param (ref $leaf)) (result (ref $items))))
  (import "reader" "root" (func $root (param (ref $root)) (result anyref)))
  (import "reader" "view" (func $view (param (ref $view)) (result arrayref)))
  (func (export "views") (result i32 i32) (local (ref $leaf))
    call $new local.tee 0 call $view local.get 0 call $read ref.eq
    local.get 0 call $root ref.cast (ref $items) local.get 0 call $read ref.eq))
(assert_return (invoke "views") (i32.const 1) (i32.const 1))

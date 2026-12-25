(module
  (rec
    (type $left (sub (struct (field i8))))
    (type $right (sub (struct (field i8))))
    (type (struct (field anyref))))
  (rec (type $child (sub final $left (struct (field i8)))) (type (struct (field i16))))
  (func (export "make") (param i32) (result (ref $child)) local.get 0 struct.new $child)
  (func (export "left") (param eqref) (result i32) local.get 0 ref.test (ref $left))
  (func (export "right") (param eqref) (result i32) local.get 0 ref.test (ref $right))
  (func (export "cast") (param eqref) (result (ref null $child)) local.get 0 ref.cast (ref null $child))
  (func (export "read") (param eqref) (result i32)
    local.get 0 ref.cast (ref $child) struct.get_s $child 0))

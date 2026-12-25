(module
  (rec
    (type $left (sub (struct (field i8))))
    (type $right (sub (struct (field i8))))
    (type (struct (field anyref))))
  (rec (type $child (sub final $left (struct (field i8)))) (type (struct (field i16))))
  (import "api" "make" (func (param i32) (result (ref $child)))))

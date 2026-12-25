(module
  (rec
    (type $a (struct (field i32) (field (mut (ref null $b)))))
    (type $b (struct (field (ref $a)))))
  (rec (type $x (struct (field i32) (field (mut (ref null $y)))))
    (type $y (struct (field (ref null $x)))))
  (func (export "new") (result (ref $a)) struct.new_default $a)
  (func (export "other") (result (ref $x)) struct.new_default $x)
  (func (export "read") (param (ref $x)) (result i32) local.get 0 struct.get $x 0))

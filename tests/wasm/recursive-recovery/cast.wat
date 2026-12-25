(module
  (rec
    (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (func (export "run") (param eqref) (result i32) local.get 0 ref.cast (ref $a) array.len))

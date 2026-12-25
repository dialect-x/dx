(module
  (rec
    (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (func (export "run") (result (ref $a) i32) unreachable))

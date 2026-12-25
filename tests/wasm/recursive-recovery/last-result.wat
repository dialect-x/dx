(module
  (rec
    (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (func (export "run") (result i32 (ref null $a)) unreachable))

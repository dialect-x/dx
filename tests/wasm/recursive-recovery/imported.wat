(module
  (rec
    (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (import "m" "make" (func $make (result (ref $a))))
  (func (export "run") call $make drop))

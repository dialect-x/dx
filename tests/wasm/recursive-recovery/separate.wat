(module
  (rec
    (type $n (struct (field (mut (ref null $a)))))
    (type $a (array (mut (ref null $n)))))
  (type $other (array (mut (ref null $n))))
  (func (export "member") (result (ref $a)) i32.const 1 array.new_default $a)
  (func (export "other") (result (ref $other)) i32.const 2 array.new_default $other)
  (func (export "length") (param (ref $other)) (result i32) local.get 0 array.len))

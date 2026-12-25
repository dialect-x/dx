(module
  (rec (type $a (struct (field (ref null $b))))
    (type $b (struct (field (ref null $c))))
    (type $c (struct (field (ref null $a)))))
  (func (export "a") (result (ref $a)) struct.new_default $a)
  (func (export "b") (param (ref $a)) (result (ref $b))
    local.get 0 struct.new $c struct.new $b)
  (func (export "read") (param (ref $b)) (result (ref null $a))
    local.get 0 struct.get $b 0 struct.get $c 0))

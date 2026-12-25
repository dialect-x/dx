(module
  (rec (type $a (func (result i32))) (type $left (struct (field (ref $a)))))
  (rec (type $right (struct (field (ref $b)))) (type $b (func (result i32))))
  (rec (type $c (func (param (ref $self)) (result i32))) (type $self (struct (field (ref $c)))))
  (func (export "sum") (param (ref $left) (ref $right) (ref $self)) (result i32)
    local.get 0 struct.get $left 0 call_ref $a
    local.get 1 struct.get $right 0 call_ref $b i32.add
    local.get 2 local.get 2 struct.get $self 0 call_ref $c i32.add))

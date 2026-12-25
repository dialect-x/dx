(module
  (rec (type $a (struct (field (ref null $b))))
    (type $b (sub (struct (field (ref null $a))))))
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result (ref $b)))))
  (func (export "run") (param (ref $node)) (result i32)
    local.get 0 local.get 0 struct.get $node 0 call_ref $visit struct.get $b 0 ref.is_null))

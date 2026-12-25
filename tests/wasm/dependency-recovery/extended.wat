(module
  (rec (type $a (sub (struct (field (ref null $b)))))
    (type $b (sub final $a (struct (field (ref null $b)) (field (ref null $open)))))
    (type $open (sub (func))))
  (type $id (func (result (ref $a))))
  (func (export "run") (param (ref $id)) (result i32) local.get 0 call_ref $id ref.is_null))

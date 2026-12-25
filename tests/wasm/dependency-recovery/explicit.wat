(module
  (rec (type $a (struct))
    (type $b (struct (field (ref null $a)))))
  (type $id (func (result (ref $a))))
  (func (export "run") (param (ref $id)) (result i32) local.get 0 call_ref $id ref.is_null))

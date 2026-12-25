(module
  (type $required (struct (field (ref $required)) (field (ref null $required))))
  (type $optional (struct (field (ref null $optional)) (field (ref null $optional))))
  (func (export "required") (param (ref null $required)) (result i32) local.get 0 ref.is_null)
  (func (export "empty") (result (ref $optional)) struct.new_default $optional)
  (func (export "right") (param (ref $optional)) (result (ref null $optional))
    local.get 0 struct.get $optional 1))

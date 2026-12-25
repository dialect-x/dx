(module
  (type $data (array (mut i32)))
  (rec (type $node (struct (field (ref $cb))))
    (type $cb (func (param (ref $node)) (result (ref null $data)))))
  (func (export "use") (param (ref $node)) (result i32)
    local.get 0 local.get 0 struct.get $node 0 call_ref $cb ref.as_non_null i32.const 0 array.get $data))

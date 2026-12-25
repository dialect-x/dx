(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (type $keep (func (param (ref $node)) (result (ref $node))))
  (func (export "dispatch") (param (ref $keep) (ref $node)) (result (ref $node)) local.get 1 local.get 0 call_ref $keep)
  (func (export "tail") (param (ref $keep) (ref $node)) (result (ref $node)) local.get 1 local.get 0 return_call_ref $keep))

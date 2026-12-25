(module
  (type $left (func (result (ref $left))))
  (type $peer-left (func (result (ref $peer-left))))
  (func $left (export "left") (type $left) ref.func $left)
  (table 1 funcref) (elem (i32.const 0) func $left)
  (func (export "run") (param (ref $left)) (result (ref $left)) local.get 0 return_call_ref $peer-left)
  (func (export "slot") (result (ref $left)) i32.const 0 call_indirect (type $peer-left)))

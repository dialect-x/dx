(module
  (rec (type $left (func (result (ref $right)))) (type $right (func (result (ref $left)))))
  (rec (type $peer-left (func (result (ref $peer-right)))) (type $peer-right (func (result (ref $peer-left)))))
  (func $left (export "left") (type $left) ref.func $right)
  (func $right (export "right") (type $peer-right) ref.func $left)
  (table 1 funcref) (elem (i32.const 0) func $left)
  (func (export "run") (param (ref $left)) (result (ref $right)) local.get 0 return_call_ref $peer-left)
  (func (export "slot") (result (ref $right)) i32.const 0 call_indirect (type $peer-left)))

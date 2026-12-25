(module
  (type $step (func (param i32) (result i32)))
  (type $hooks (array (mut (ref null $step))))
  (func $double (type $step) local.get 0 i32.const 2 i32.mul)
  (elem $entries (ref null $step) (ref.func $double) (ref.null $step))
  (func (export "get") (result (ref $hooks))
    i32.const 0 i32.const 2 array.new_elem $hooks $entries))

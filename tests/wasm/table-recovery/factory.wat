(module
  (type $s (struct)) (type $a (array i32))
  (func (export "record") (result eqref) struct.new $s)
  (func (export "array") (param i32) (result eqref) local.get 0 array.new_default $a))

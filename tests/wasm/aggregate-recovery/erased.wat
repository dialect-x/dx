(module
  (type $a (array i32))
  (table $t 3 eqref (array.new_default $a (i32.const 1)))
  (elem (table $t) (i32.const 2) (ref $a) (array.new_fixed $a 1 (i32.const 0)))
  (func (export "run") (param i32) (result i32)
    i32.const 0 table.get $t local.get 0 table.get $t ref.eq))

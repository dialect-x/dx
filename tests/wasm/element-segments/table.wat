(module
  (type $t (func))
  (func $f (type $t))
  (table 1 funcref)
  (elem (i32.const 0) func $f)
  (elem declare funcref (ref.null func) (ref.func $f)))

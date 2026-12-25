(module
  (type $f (func (result i32)))
  (type $k (cont $f))
  (import "host" "absent" (global $seed nullcontref))
  (global $alias nullcontref (global.get $seed))
  (global $direct (ref null $k) (global.get $seed))
  (global $indirect (ref null $k) (global.get $alias))
  (func (export "run") (result i32)
    global.get $direct ref.is_null global.get $indirect ref.is_null i32.add))

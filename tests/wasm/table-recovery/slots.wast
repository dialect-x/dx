(register "placed")
(module
  (type $f (func (param i32) (result i32)))
  (import "placed" "slots" (table $slots 1 funcref))
  (func (export "read") (param i32) (result i32)
    i32.const 21 local.get 0 call_indirect $slots (type $f)))

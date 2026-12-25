(module
  (type $a (sub (array i8)))
  (import "m" "read" (func $read (result (ref $a))))
  (func (export "run") call $read i32.const 0 i32.const 1 array.set $a))

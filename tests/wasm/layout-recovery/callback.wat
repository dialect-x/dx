(module
  (type $a (sub (array i8))) (type $outer (func (result (ref $a))))
  (import "m" "read" (func $read (result (ref $a))))
  (import "m" "use" (func $use (param (ref null $outer))))
  (func (export "run") call $read drop ref.null $outer call $use))

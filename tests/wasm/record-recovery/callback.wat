(module
  (type $leaf (struct (field i32)))
  (type $read (func (result (ref $leaf))))
  (import "lib" "read" (func $read (type $read)))
  (import "lib" "use" (func $use (param (ref null $read))))
  (func (export "first") (result i32) call $read struct.get $leaf 0)
  (func (export "both") call $read drop ref.null $read call $use))

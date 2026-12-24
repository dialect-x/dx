(module
  (rec
    (type $entry (func (param (ref $closure)) (result i32)))
    (type $closure (sub (struct (field (ref $entry))))))
  (import "program" "offer" (func $offer (result (ref $closure))))
  (import "program" "invoke" (func $invoke (param (ref $closure)) (result i32)))
  (func (export "exchange") (result i32) (call $invoke (call $offer))))

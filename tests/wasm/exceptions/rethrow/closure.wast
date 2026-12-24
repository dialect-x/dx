;; Keep the actual closure alive across calls to the checker.
(module
  (rec
    (type $code (func (param (ref $closure)) (result i32)))
    (type $closure (sub (struct (field (ref $code))))))
  (import "capture" "delayed" (func $delayed (result (ref $closure))))
  (import "capture" "invoke" (func $invoke (param (ref $closure)) (result i32)))
  (global $callback (mut (ref null $closure)) (ref.null $closure))
  (func (export "delay") call $delayed global.set $callback)
  (func (export "invoke") (result i32) global.get $callback ref.as_non_null call $invoke))
(register "closure")

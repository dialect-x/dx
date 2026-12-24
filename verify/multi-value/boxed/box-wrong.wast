(module
  @pair@
  (import "provider" "make" (func $make (param i32) (result (ref $pair))))
  (import "provider" "values" (func $values (param i32) (result i32 i64)))
  (export "make" (func @wrong@))
  (export "values" (func @wrong@)))
(register "p")

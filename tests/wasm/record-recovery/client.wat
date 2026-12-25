(module
  (type $leaf (struct (field i32)))
  (type $wrapper (struct (field (ref $leaf))))
  (import "lib" "new" (func $make (param i32) (result (ref $leaf))))
  (import "lib" "value" (func $value (param (ref $leaf)) (result i32)))
  (func (export "run") (param i32) (result i32)
    local.get 0 call $make struct.new $wrapper struct.get $wrapper 0 call $value))

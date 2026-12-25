;; Keep the original reader and replace only the constructor with a mutable result.
(register "original" $leaf)
(module
  (type $leaf (struct (field i32)))
  (type $mutable (struct (field (mut i32))))
  (import "original" "value" (func $value (param (ref $leaf)) (result i32)))
  (export "value" (func $value))
  (func (export "new") (param i32) (result (ref $mutable)) local.get 0 struct.new $mutable))
(register "lib")

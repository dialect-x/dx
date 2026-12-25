(module
  (type $text (array (mut i16)))
  (import "names" "bare" (func $bare (result (ref $text))))
  (import "names" "path" (func $path (result (ref $text))))
  (import "lib" "suffix" (func $suffix (param (ref $text)) (result i32)))
  (func (export "bare") (result i32) call $bare call $suffix)
  (func (export "path") (result i32) call $path call $suffix))
(assert_return (invoke "bare") (i32.const -1))
(assert_return (invoke "path") (i32.const 2))

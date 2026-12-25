(module
  (type $leaf (struct (field i32)))
  (type $items (array (mut (ref $leaf))))
  (import "lib" "items" (func $items (result (ref $items))))
  (func (export "run") (result i32) call $items array.len))

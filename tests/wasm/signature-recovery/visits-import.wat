(module
  (rec (type $node (struct (field (ref $visit))))
    (type $visit (func (param (ref $node)) (result i32))))
  (import "lib" "get" (func $get (result (ref $visit))))
  (func (export "run") call $get drop))

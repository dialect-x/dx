(module
  (type $bytes (array (mut i8)))
  (type $run (func (param (ref eq)) (result i32 i32)))
  (type $meta (struct (field i32)))
  (type $ops (struct (field (ref $bytes) (ref null $run) (ref null $meta))))
  (type $base (sub (struct (field (ref $ops)))))
  (type $item (sub final $base (struct (field (ref $ops) i32))))
  (import "lib" "write" (func (param (ref $item) i32)))
  (export "write" (func 0)))

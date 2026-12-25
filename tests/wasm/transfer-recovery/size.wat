(module
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i32))))
  (import "env" "slots" (table $slots 1 (ref null $base)))
  (func (export "size") (result i32) table.size $slots))

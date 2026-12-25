(module
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)) (field i64))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
  (import "env" "seed" (global $seed (ref $leaf)))
  (import "env" "slot" (global $slot (mut (ref null $base))))
  (global (export "view") (ref $base) (global.get $seed))
  (func (export "clear") ref.null $base global.set $slot))

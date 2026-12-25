(module
  (type $words (array (mut i32)))
  (rec (type $root (sub (struct)))
    (type $node (sub final $root (struct (field (ref $words) (mut i32)))))
    (type (func (param f64 i64))))
  ;; extra
  (func $make (result (ref $root)) array.new_fixed $words 0 i32.const 0 struct.new $node)
  (func (export "size") (result i32)
    call $make ref.cast (ref $node) struct.get $node 0 array.len))

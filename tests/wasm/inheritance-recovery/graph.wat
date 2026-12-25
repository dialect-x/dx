(module
  (rec (type $root (sub (struct (field (mut (ref null $links))))))
       (type $child (sub final $root (struct (field (mut (ref null $links))) (field i32))))
       (type $links (array (mut (ref $child)))))
  (func (export "make") (result (ref $child)) struct.new_default $child)
  (func (export "link") (param (ref $root) (ref $child))
    local.get 0 local.get 1 i32.const 1 array.new $links struct.set $root 0)
  (func (export "head") (param (ref $child)) (result (ref $child))
    local.get 0 struct.get $child 0 i32.const 0 array.get $links))

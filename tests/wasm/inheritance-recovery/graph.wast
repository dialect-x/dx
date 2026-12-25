(module
  (rec (type $root (sub (struct (field (mut (ref null $links))))))
    (type $child (sub final $root (struct (field (mut (ref null $links))) (field i32))))
    (type $links (array (mut (ref $child)))))
  (import "reader" "make" (func $leaf (result (ref $child))))
  (import "writer" "make" (func $child (result (ref $child))))
  (import "writer" "link" (func $link (param (ref $root) (ref $child))))
  (import "reader" "head" (func $head (param (ref $child)) (result (ref $child))))
  (func (export "edge") (result i32) (local (ref $child)) (local (ref $child))
    call $leaf local.tee 0 call $child local.tee 1 call $link
    local.get 0 call $head local.get 1 ref.eq))
(assert_return (invoke "edge") (i32.const 1))

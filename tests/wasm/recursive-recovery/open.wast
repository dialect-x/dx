(module
  (rec (type $node (sub (struct (field (ref null $edges)))))
    (type $edges (array (mut (ref $node)))))
  (import "make" "new" (func $new (result (ref $node))))
  (import "use" "wrap" (func $wrap (param (ref $node)) (result (ref $edges))))
  (import "make" "get" (func $get (param (ref $edges)) (result (ref $node))))
  (func (export "same") (result i32) (local (ref $node))
    call $new local.tee 0 call $wrap call $get local.get 0 ref.eq))
(assert_return (invoke "same") (i32.const 1))

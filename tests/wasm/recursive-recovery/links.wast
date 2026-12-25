(module
  (rec
    (type $node (struct (field (mut (ref null $c))) (field (mut (ref null $d)))))
    (type $a (array (mut (ref $node))))
    (type $b (array (mut (ref null $node))))
    (type $c (array (mut (ref null $a))))
    (type $d (array (mut (ref $b)))))
  (import "make" "new" (func $new (result (ref $node))))
  (import "use" "full" (func $full (param (ref $node)) (result (ref $a))))
  (import "make" "maybe" (func $maybe (result (ref $b))))
  (import "make" "outer" (func $outer (param (ref null $a)) (result (ref $c))))
  (import "use" "outer" (func $empty (param (ref null $a)) (result (ref $c))))
  (import "use" "rows" (func $rows (param (ref $b)) (result (ref $d))))
  (import "single" "rows" (func $single (param (ref $b)) (result (ref $d))))
  (import "use" "attach" (func $attach (param (ref $node) (ref $c) (ref $d))))
  (import "make" "attach" (func $replace (param (ref $node) (ref $c) (ref $d))))
  (import "make" "left" (func $left (param (ref $node)) (result (ref $node))))
  (import "make" "right" (func $right (param (ref $node)) (result (ref null $node))))
  (import "use" "put" (func $put (param (ref $b) (ref null $node))))
  (import "use" "left" (func $missing (param (ref $node)) (result (ref $node))))
  (import "use" "right" (func $saved (param (ref $node)) (result (ref null $node))))
  (global $item (mut (ref null $node)) ref.null $node)
  (func (export "link") (result i32 i32 i32) (local $n (ref $node)) (local $m (ref $b))
    call $new local.tee $n global.set $item
    call $maybe local.set $m
    local.get $n local.get $n call $full call $outer local.get $m call $rows call $attach
    local.get $n call $left local.get $n ref.eq
    local.get $n call $right ref.is_null
    local.get $m local.get $n call $put
    local.get $n call $right local.get $n ref.eq
    local.get $n ref.null $a call $empty local.get $m call $single call $replace)
  (func (export "missing") global.get $item ref.as_non_null call $missing drop)
  (func (export "saved") (result i32)
    global.get $item ref.as_non_null call $saved global.get $item ref.eq))
(assert_return (invoke "link") (i32.const 1) (i32.const 1) (i32.const 1))
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "saved") (i32.const 1))

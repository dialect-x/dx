(module
  (rec (type $node (struct (field (ref null $edges))))
    (type $link (struct (field (ref $node))))
    (type $edges (array (mut (ref null $link)))))
  (import "single" "empty" (func $empty (result (ref $edges))))
  (import "original" "node" (func $new (param (ref $edges)) (result (ref $node))))
  (import "rebuilt" "node" (func $other (param (ref $edges)) (result (ref $node))))
  (import "original" "put" (func $put (param (ref $edges) (ref $node))))
  (import "rebuilt" "put" (func $set (param (ref $edges) (ref $node))))
  (import "original" "read" (func $read (param (ref $node)) (result (ref $node))))
  (import "rebuilt" "read" (func $get (param (ref $node)) (result (ref $node))))
  (global $items (mut (ref null $edges)) ref.null $edges)
  (global $first (mut (ref null $node)) ref.null $node)
  (func $init call $empty global.set $items global.get $items ref.as_non_null call $new global.set $first)
  (start $init)
  (func (export "missing") global.get $first ref.as_non_null call $get drop)
  (func (export "replace") (result i32 i32)
    (local $e (ref $edges)) (local $n (ref $node)) (local $next (ref $node))
    global.get $items ref.as_non_null local.tee $e
    global.get $first ref.as_non_null local.tee $n call $set
    local.get $n call $read local.get $n ref.eq
    local.get $e local.get $e call $other local.tee $next call $put
    local.get $n call $get local.get $next ref.eq))
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "replace") (i32.const 1) (i32.const 1))

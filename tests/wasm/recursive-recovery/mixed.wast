(module
  (rec (type $node (struct (field (mut (ref null $edges)))))
    (type $edges (array (mut (ref (;nullable;) $node)))))
  (import "make" "new" (func $new (result (ref $node))))
  (import "use" "new" (func $other (result (ref $node))))
  (import "make" "attach" (func $attach (param (ref $node) (ref $edges))))
  (import "use" "read" (func $read (param (ref $node)) (result (ref null $edges))))
  (import "use" "edges" (func $edges (param (ref $node)) (result (ref $edges))))
  (import "make" "get" (func $get (param (ref $edges)) (result (ref (;nullable;) $node))))
  (import "use" "get" (func $peek (param (ref $edges)) (result (ref (;nullable;) $node))))
  (import "make" "set" (func $set (param (ref $edges) (ref (;nullable;) $node))))
  (import "use" "set" (func $clear (param (ref $edges) (ref (;nullable;) $node))))
  (func (export "exchange") (result i32)
    (local $n (ref $node)) (local $e (ref $edges)) (local $next (ref $node))
    call $new local.tee $n call $read ref.is_null
    local.get $n local.get $n call $edges local.tee $e call $attach
    local.get $n call $read local.get $e ref.eq i32.and
    local.get $e call $get local.get $n ref.eq i32.and
    local.get $e call $other local.tee $next call $set
    local.get $e call $peek local.get $next ref.eq i32.and
    ;; optional: local.get $e ref.null $node call $clear
    ;; optional: local.get $e call $get ref.is_null i32.and
  ))
(assert_return (invoke "exchange") (i32.const 1))

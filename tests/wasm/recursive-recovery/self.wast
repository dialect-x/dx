(module
  (type $node (struct (field i32) (field (mut (ref null $node)))))
  (type $head (struct (field i32) (field (mut (ref null $node)))))
  (import "make" "new" (func $new (param i32) (result (ref $node))))
  (import "use" "new" (func $other (param i32) (result (ref $node))))
  (import "make" "link" (func $link (param (ref $node) (ref null $node))))
  (import "use" "link" (func $set (param (ref $node) (ref null $node))))
  (import "make" "next" (func $next (param (ref $node)) (result (ref null $node))))
  (import "use" "next" (func $get (param (ref $node)) (result (ref null $node))))
  (import "make" "value" (func $value (param (ref null $node)) (result i32)))
  (import "use" "value" (func $read (param (ref null $node)) (result i32)))
  (import "make" "head" (func $head (param (ref $node)) (result (ref $head))))
  (import "use" "first" (func $first (param (ref $head)) (result (ref null $node))))
  (global $a (mut (ref null $node)) ref.null $node)
  (global $b (mut (ref null $node)) ref.null $node)
  (func (export "start") (result i32)
    i32.const 7 call $new global.set $a
    i32.const 42 call $other global.set $b
    global.get $a ref.as_non_null call $get ref.is_null)
  (func (export "missing") ref.null $node call $read drop)
  (func (export "cycle") (result i32 i32 i32 i32 i32) (local $x (ref $node)) (local $y (ref $node))
    global.get $a ref.as_non_null local.tee $x global.get $b ref.as_non_null local.tee $y call $set
    local.get $x call $next local.get $y ref.eq
    local.get $x call $get call $value
    local.get $y local.get $x call $link
    local.get $x call $get ref.as_non_null call $get local.get $x ref.eq
    local.get $x ref.null $node call $link
    local.get $x call $get ref.is_null
    local.get $x call $head call $first local.get $x ref.eq))
(assert_return (invoke "start") (i32.const 1))
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "cycle") (i32.const 1) (i32.const 42) (i32.const 1) (i32.const 1) (i32.const 1))

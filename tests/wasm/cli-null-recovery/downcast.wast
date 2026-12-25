(module
  (type $base (sub (struct)))
  (type $leaf (sub final $base (struct)))
  (type $other (struct))
  (import "make" "base" (func $base (result (ref $base))))
  (import "make" "leaf" (func $leaf (result (ref $leaf))))
  (import "make" "other" (func $other (result (ref $other))))
  (import "use" "parent" (func $parent (param (ref null $base)) (result (ref $leaf))))
  (import "use" "erased" (func $erased (param anyref) (result anyref)))
  (import "use" "nullable" (func $nullable (param anyref) (result i32)))
  (global $b (mut (ref null $base)) ref.null $base)
  (global $l (mut (ref null $leaf)) ref.null $leaf)
  (func (export "parent") (result i32)
    call $base global.set $b
    call $leaf global.set $l
    global.get $l call $parent global.get $l ref.eq)
  (func (export "base") global.get $b call $parent drop)
  (func (export "missing") ref.null $base call $parent drop)
  (func (export "leaf") global.get $l call $erased drop)
  (func (export "nullable") (result i32 i32 i32)
    global.get $l call $nullable
    ref.null any call $nullable
    ref.null any call $erased ref.is_null)
  (func $reject (param eqref) (result i32 i32)
    local.get 0 call $erased ref.cast (ref eq) local.get 0 ref.eq
    local.get 0 call $nullable)
  (func (export "others") (result i32 i32 i32 i32 i32 i32)
    global.get $b call $reject
    call $other call $reject
    i32.const 42 ref.i31 call $reject))
(assert_return (invoke "parent") (i32.const 1))
(assert_trap (invoke "base") "unreachable")
(assert_trap (invoke "missing") "unreachable")
(assert_trap (invoke "leaf") "unreachable")
(assert_return (invoke "nullable") (i32.const 0) (i32.const 1) (i32.const 1))
(assert_return (invoke "others")
  (i32.const 1) (i32.const -1) (i32.const 1) (i32.const -1) (i32.const 1) (i32.const -1))

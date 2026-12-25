(module
  (type $tree (array (mut (ref null $tree))))
  (import "make" "make" (func $make (param i32) (result (ref $tree))))
  (import "put" "put" (func $put (param (ref $tree) (ref null $tree))))
  (import "head" "head" (func $head (param (ref $tree)) (result (ref null $tree))))
  (global $root (mut (ref null $tree)) ref.null $tree)
  (global $child (mut (ref null $tree)) ref.null $tree)
  (func (export "root") (result (ref $tree)) global.get $root ref.as_non_null)
  (func (export "child") (result (ref $tree)) global.get $child ref.as_non_null)
  (func (export "link") (result i32 i32 i32 i32) (local $a (ref $tree)) (local $b (ref $tree))
    i32.const 1 call $make local.tee $a global.set $root
    i32.const 1 call $make local.tee $b global.set $child
    local.get $a call $head ref.is_null
    local.get $a local.get $b call $put
    local.get $a call $head local.get $b ref.eq
    local.get $b local.get $a call $put
    local.get $a call $head ref.as_non_null call $head local.get $a ref.eq
    local.get $a ref.null $tree call $put
    local.get $a call $head ref.is_null)
  (func (export "empty") i32.const 0 call $make call $head drop))
(register "nodes")
(assert_return (invoke "link") (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_trap (invoke "empty") "out of bounds array access")

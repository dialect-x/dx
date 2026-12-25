(module
  (type $t (array (mut (ref null $t))))
  (import "nodes" "root" (func $root (result (ref $t))))
  (import "nodes" "child" (func $child (result (ref $t))))
  (import "make" "repeat" (func $repeat (param (ref $t)) (result (ref $t))))
  (import "make" "pair" (func $pair (param (ref $t)) (result (ref $t))))
  (import "make" "head" (func $head (param (ref $t)) (result (ref null $t))))
  (import "make" "second" (func $second (param (ref $t)) (result (ref null $t))))
  (func (export "check") (result i32 i32 i32 i32) (local (ref $t))
    call $child call $repeat local.tee 0 call $head call $child ref.eq
    local.get 0 call $second call $child ref.eq
    call $root call $pair local.tee 0 call $head ref.is_null
    local.get 0 call $second call $root ref.eq))
(assert_return (invoke "check") (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1))
(module
  (type $t (array (mut (ref null $t))))
  (type $outer (array (mut (ref null $t))))
  (import "make" "outer" (func $outer (param i32) (result (ref $outer))))
  (export "make" (func $outer)))
(register "make")

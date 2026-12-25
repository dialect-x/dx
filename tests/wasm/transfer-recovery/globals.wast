(module $globals
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)) (field i64))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
  (import "env" "seed" (global $seed (ref $leaf)))
  (import "env" "alias" (global $alias (ref null $base)))
  (import "env" "slot" (global $slot (mut (ref null $base))))
  (import "env" "fresh" (global $fresh (ref $base)))
  (import "env" "missing" (global $missing (ref null $base)))
  (import "client" "view" (global $view (ref $base)))
  (import "client" "clear" (func $clear))
  (import "env" "write" (func $write (param i32)))
  (import "env" "read" (func $read (result i32)))
  (func (export "before") (result i32 i32 i32 i32 i32)
    global.get $alias global.get $seed ref.eq
    global.get $slot global.get $seed ref.eq
    global.get $fresh global.get $seed ref.eq
    global.get $missing ref.is_null
    global.get $view global.get $seed ref.eq)
  (func (export "after") (result i32 i32 i32 i32)
    call $clear global.get $slot ref.is_null
    i32.const 42 call $write call $read
    global.get $view struct.get $base 0
    global.get $fresh struct.get $base 0))
(assert_return (invoke "before") (i32.const 1) (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 1))
(module
  (type $base (sub (struct (field (mut i32)))))
  (type $mid (sub $base (struct (field (mut i32)) (field i64))))
  (type $leaf (sub final $mid (struct (field (mut i32)) (field i64) (field i32))))
  (import "env" "seed" (global $seed (ref $leaf)))
  (import "env" "exact" (global $exact (mut (ref null $leaf))))
  (export "seed" (global $seed))
  (export "slot" (global $exact)))
(register "env")

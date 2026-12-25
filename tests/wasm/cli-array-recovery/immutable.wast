(module
  (type $fixed (array i32))
  (rec
    (type $node (struct (field (ref null $links)) (field (ref null $edges))))
    (type $links (array (mut (ref null $node))))
    (type $edges (array (ref null $node))))
  (import "make" "make" (func $make (result (ref $edges))))
  (import "use" "has-null" (func $has-null (param (ref $edges)) (result i32)))
  (import "make" "empty" (func $empty (result i32)))
  (import "make" "zeros" (func $zeros (param i32) (result (ref $fixed))))
  (import "make" "repeat" (func $repeat (result (ref $fixed))))
  (import "make" "data" (func $data (result (ref $fixed))))
  (import "make" "literal" (func $literal (result (ref $fixed))))
  (import "use" "read" (func $read (param (ref $fixed) i32) (result i32)))
  (import "use" "copy" (func $copy (param (ref $fixed)) (result i32)))
  (func (export "initialize") (result i32 i32 i32)
    call $make call $has-null
    call $empty
    i32.const 3 call $zeros i32.const 2 call $read)
  (func (export "bounds") (result i32) i32.const 0 call $zeros i32.const 0 call $read)
  (func (export "values") (result i32 i32 i32)
    call $repeat i32.const 1 call $read
    call $data i32.const 0 call $read
    call $literal call $copy))
(assert_return (invoke "initialize") (i32.const 0) (i32.const 0) (i32.const 0))
(assert_trap (invoke "bounds") "out of bounds array access")
(assert_return (invoke "values") (i32.const 19) (i32.const 42) (i32.const 25))

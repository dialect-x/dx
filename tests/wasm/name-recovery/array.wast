(module
  (type $values (array (mut i32)))
  (type $rows (array (ref null $values)))
  (type $bytes (array (mut i8)))
  (import "maker" "make" (func $make (result (ref $values))))
  (import "maker" "bytes" (func $bytes (result (ref $bytes))))
  (import "maker" "empty" (func $empty (result (ref null $values))))
  (import "maker" "wrap" (func $wrap (param (ref null $values)) (result (ref $rows))))
  (import "reader" "head" (func $head (param (ref $rows)) (result (ref null $values))))
  (import "reader" "read" (func $read (param (ref $values)) (result i32)))
  (import "reader" "cast" (func $cast (param anyref) (result (ref null $values))))
  (import "selected" "matches" (func $matches (param anyref) (result i32)))
  (func (export "check") (result i32 i32 i32 i32)
    (local $v (ref $values))
    call $make local.tee $v call $matches
    call $bytes call $matches
    local.get $v call $cast local.get $v ref.eq
    local.get $v call $wrap call $head ref.as_non_null call $read)
  (func (export "empty") (result (ref null $values)) call $empty call $cast)
  (func (export "wrong") (result (ref null $values)) call $bytes call $cast))
(assert_return (invoke "check") (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 42))
(assert_return (invoke "empty") (ref.null none))
(assert_trap (invoke "wrong") "cast failure")

(module
  (type $buf (array (mut i8)))
  (type $row (array (mut (ref $buf))))
  (type $matrix (array (mut (ref null $row))))
  (import "make" "create" (func $create (param i32) (result (ref $matrix))))
  (import "use" "row" (func $row (param (ref $matrix)) (result arrayref)))
  (import "use" "read" (func $read (param (ref $matrix)) (result i32)))
  (import "use" "put" (func $put (param (ref $matrix) i32)))
  (import "use" "copy" (func $copy (param (ref $matrix))))
  (import "single" "read" (func $single (param (ref $matrix)) (result i32)))
  (func (export "empty") (result i32) i32.const 1 call $create call $read)
  (func (export "run") (result i32) (local $m (ref $matrix)) (local $old arrayref)
    i32.const 1 call $create local.tee $m call $row ref.is_null
    local.get $m i32.const 511 call $put
    local.get $m call $single i32.const 255 i32.eq i32.and
    local.get $m call $row local.set $old
    local.get $m call $row local.get $old ref.eq i32.and
    local.get $m call $copy
    local.get $m call $read i32.const 47 i32.eq i32.and
    local.get $m call $row local.get $old ref.eq i32.eqz i32.and))
(assert_trap (invoke "empty") "null reference")
(assert_return (invoke "run") (i32.const 1))

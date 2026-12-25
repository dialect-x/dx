(module
  (type $byte (struct (field i8)))
  (type $half (struct (field i16)))
  (import "make" "make" (func $make (param i32) (result (ref $byte))))
  (import "make" "half" (func $half (result (ref $half))))
  (import "use" "is" (func $is (param eqref) (result i32)))
  (import "use" "known" (func $known (param (ref $byte)) (result (ref $byte))))
  (import "use" "maybe" (func $maybe (param anyref) (result (ref null $byte))))
  (import "use" "read" (func $read (param eqref) (result i32)))
  (import "known" "known" (func $widened (param (ref $byte)) (result (ref $byte))))
  (import "read" "read" (func $selected (param eqref) (result i32)))
  (func (export "is-null") (result i32) ref.null eq call $is)
  (func (export "is-half") (result i32) call $half call $is)
  (func (export "maybe-null") (result i32) ref.null any call $maybe ref.is_null)
  (func (export "maybe-half") call $half call $maybe drop)
  (func (export "read-null") ref.null eq call $read drop)
  (func (export "read-half") call $half call $read drop)
  (func (export "check") (param i32) (result i32 i32) (local $b (ref $byte))
    local.get 0 call $make local.tee $b call $is i32.const 1 i32.ne if unreachable end
    local.get $b call $known local.get $b ref.eq i32.eqz if unreachable end
    local.get $b call $widened local.get $b ref.eq i32.eqz if unreachable end
    local.get $b call $maybe local.get $b ref.eq i32.eqz if unreachable end
    local.get $b call $read local.get $b call $selected))
(assert_return (invoke "is-null") (i32.const 0))
(assert_return (invoke "is-half") (i32.const 0))
(assert_return (invoke "maybe-null") (i32.const 1))
(assert_trap (invoke "maybe-half") "cast failure")
(assert_trap (invoke "read-null") "cast failure")
(assert_trap (invoke "read-half") "cast failure")

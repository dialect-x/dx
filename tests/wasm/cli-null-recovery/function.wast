(module
  (type $f (func (param i32) (result i32)))
  (import "provider" "identity" (func $identity (type $f)))
  (import "env" "ticks" (func $ticks (result i32)))
  (import "env" "change" (func $change))
  (import "consumer" "cell" (global $cell (mut nullfuncref)))
  (import "consumer" "wide" (global $wide funcref))
  (import "consumer" "typed" (global $typed (ref null $f)))
  (import "consumer" "slots" (table $slots 2 nullfuncref))
  (import "consumer" "id" (func $id (param nullfuncref) (result nullfuncref)))
  (import "consumer" "read" (func $read (result nullfuncref)))
  (import "consumer" "asTyped" (func $asTyped (param nullfuncref) (result (ref null $f))))
  (import "consumer" "asWide" (func $asWide (param nullfuncref) (result funcref)))
  (import "consumer" "cast" (func $cast (param funcref) (result nullfuncref)))
  (import "consumer" "test" (func $test (param funcref) (result i32)))
  (import "consumer" "callbacks" (table $callbacks 2 (ref null $f)))
  (import "consumer" "copy" (func $copy))
  (import "consumer" "fromTyped" (func $fromTyped (param (ref null $f)) (result nullfuncref)))
  (import "consumer" "known" (func $known (param nullfuncref) (result (ref null $f))))
  (import "consumer" "local" (func $local (result nullfuncref)))
  (import "consumer" "empty" (func $empty (param (ref nofunc)) (result (ref $f))))
  (import "consumer" "invoke" (func $invoke (param nullfuncref) (result i32)))
  (import "consumer" "indirect" (func $indirect (result i32)))
  (import "consumer" "get" (func $get (result nullfuncref)))
  (elem declare func $identity)
  (func (export "nulls") (result i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32 i32)
    call $get ref.is_null
    call $read ref.is_null
    ref.null nofunc call $id ref.is_null
    ref.null nofunc call $asTyped ref.is_null
    ref.null nofunc call $asWide ref.is_null
    global.get $wide ref.is_null
    global.get $typed ref.is_null
    ref.null func call $cast ref.is_null
    ref.null func call $test
    ref.null $f call $fromTyped ref.is_null
    ref.null nofunc call $known ref.is_null
    call $local ref.is_null)
  (func (export "empty") ref.null nofunc ref.as_non_null call $empty drop)
  (func (export "invoke") ref.null nofunc call $invoke drop)
  (export "ticks" (func $ticks))
  (export "indirect" (func $indirect))
  (func (export "copy") (result i32 i32)
    i32.const 0 ref.func $identity table.set $callbacks
    i32.const 0 table.get $callbacks ref.is_null
    call $copy
    i32.const 0 table.get $callbacks ref.is_null)
  (func (export "fromTyped") ref.func $identity call $fromTyped drop)
  (export "change" (func $change))
  (func (export "test") (result i32) ref.func $identity call $test)
  (func (export "cast") ref.func $identity call $cast drop)
  (func (export "read") call $read drop)
  (func (export "id") ref.func $identity ref.cast (ref null nofunc) call $id drop)
  (func (export "cell") ref.func $identity ref.cast (ref null nofunc) global.set $cell)
  (func (export "slots") i32.const 0 ref.func $identity ref.cast (ref null nofunc) table.set $slots))
(assert_return (invoke "nulls")
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1)
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1)
  (i32.const 1) (i32.const 1) (i32.const 1) (i32.const 1))
(assert_trap (invoke "empty") "null reference")
(assert_trap (invoke "invoke") "null reference")
(assert_return (invoke "ticks") (i32.const 1))
(assert_trap (invoke "indirect") "uninitialized element")
(assert_return (invoke "ticks") (i32.const 2))
(assert_return (invoke "copy") (i32.const 0) (i32.const 1))
(assert_trap (invoke "fromTyped") "cast failure")
(invoke "change")
(assert_return (invoke "test") (i32.const 0))
(assert_trap (invoke "cast") "cast failure")
(assert_trap (invoke "read") "cast failure")
(assert_trap (invoke "id") "cast failure")
(assert_trap (invoke "cell") "cast failure")
(assert_trap (invoke "slots") "cast failure")
(assert_unlinkable
  (module (import "env" "read-wide" (func (result nullfuncref))))
  "incompatible import type")
(assert_unlinkable
  (module
    (type $f (func (param i32) (result i32)))
    (import "consumer" "empty" (func (param nullfuncref) (result (ref $f)))))
  "incompatible import type")
(assert_unlinkable
  (module (import "consumer" "id" (func (param funcref) (result nullfuncref))))
  "incompatible import type")
(assert_unlinkable
  (module (import "consumer" "cell" (global (mut funcref))))
  "incompatible import type")
(assert_unlinkable
  (module (import "consumer" "slots" (table 2 funcref)))
  "incompatible import type")

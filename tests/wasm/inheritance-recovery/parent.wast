(module
  (type $base (sub (struct (field i32))))
  (type $child (sub final $base (struct (field i32) (field i64))))
  (import "make" "make" (func $make (param i32 i64) (result (ref $child))))
  (import "use" "widen" (func $widen (param (ref null $child)) (result (ref null $base))))
  (import "use" "viaParent" (func $via (param (ref $child)) (result i32)))
  (import "use" "read" (func $read (param (ref $base)) (result i32)))
  (import "use" "extra" (func $extra (param (ref $child)) (result i64)))
  (func (export "parent") (result i32 i32 i32 i32 i64) (local (ref $child))
    ref.null $child call $widen ref.is_null
    i32.const 42 i64.const 9007199254740993 call $make local.tee 0 call $widen local.get 0 ref.eq
    local.get 0 call $via local.get 0 call $read local.get 0 call $extra))
(assert_return (invoke "parent") (i32.const 1) (i32.const 1) (i32.const 42) (i32.const 42) (i64.const 9007199254740993))
(assert_unlinkable
  (module
    (type $other (sub (struct (field i32) (field i64))))
    (type $child (sub final $other (struct (field i32) (field i64))))
    (import "use" "extra" (func (param (ref $child)) (result i64))))
  "incompatible import type")

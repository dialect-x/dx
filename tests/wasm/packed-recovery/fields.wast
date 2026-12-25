(module
  (type $byte (struct (field (mut i8))))
  (type $half (struct (field (mut i16))))
  (import "make" "small" (func $small (param i32) (result (ref $byte))))
  (import "make" "large" (func $large (param i32) (result (ref $half))))
  (import "use" "read8" (func $read8 (param (ref $byte)) (result i32)))
  (import "use" "read16" (func $read16 (param (ref $half)) (result i32)))
  (import "use" "edit8" (func $edit8 (param (ref $byte) i32) (result i32 i32)))
  (import "use" "edit16" (func $edit16 (param (ref $half) i32) (result i32 i32)))
  (func (export "read8") (param i32) (result i32) local.get 0 call $small call $read8)
  (func (export "read16") (param i32) (result i32) local.get 0 call $large call $read16)
  (func (export "edit8") (param i32) (result i32 i32) (local (ref $byte))
    i32.const 0 call $small local.tee 1 local.get 0 call $edit8
    local.get 1 struct.get_u $byte 0 local.get 0 i32.const 255 i32.and i32.ne if unreachable end)
  (func (export "edit16") (param i32) (result i32 i32) (local (ref $half))
    i32.const 0 call $large local.tee 1 local.get 0 call $edit16
    local.get 1 struct.get_u $half 0 local.get 0 i32.const 65535 i32.and i32.ne if unreachable end))
(assert_unlinkable
  (module
    (type $large (struct (field (mut i16))))
    (import "use" "edit8" (func (param (ref $large) i32) (result i32 i32))))
  "incompatible import type")
(assert_unlinkable
  (module
    (type $word (struct (field (mut i32))))
    (import "use" "edit16" (func (param (ref $word) i32) (result i32 i32))))
  "incompatible import type")

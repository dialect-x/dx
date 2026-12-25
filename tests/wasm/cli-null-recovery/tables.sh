rebuild current
rebuild access
rebuild slots slots
rebuild cells cells

{
  for module in current current-rebuilt; do
    cat <<'WAST'
(module $host
  (global $current (export "current") (mut externref) ref.null extern)
  (func (export "change") (param externref) local.get 0 global.set $current))
(register "host")
WAST
    binary_module "$module"
    cat <<'WAST'
(register "reader")
(assert_trap (invoke "pair" (ref.null extern)) "argument type mismatch")
(assert_return (invoke "pair" (ref.extern 1)) (ref.null extern) (ref.extern 1))
(assert_return (invoke $host "change" (ref.extern 2)))
(assert_return (invoke "pair" (ref.extern 1)) (ref.extern 2) (ref.extern 1))
(module (import "reader" "pair" (func (param (ref extern)) (result externref (ref extern)))))
(assert_unlinkable
  (module (import "reader" "pair" (func (param externref) (result externref (ref extern)))))
  "incompatible import type")
WAST
  done

  for provider in slots slots-rebuilt; do
    client=access
    if [[ $provider == slots ]]; then client=access-rebuilt; fi
    cat "$fixtures/conversion-host.wast"
    binary_module "$provider"
    echo '(register "m")'
    binary_module "$client"
    cat <<'WAST'
(register "client")
(module
  (import "host" "seed" (global $seed (ref extern)))
  (import "m" "slots" (table $slots 2 3 externref))
  (import "client" "read" (func $read (param i32) (result externref)))
  (import "client" "write" (func $write (param externref)))
  (export "write" (func $write))
  (func (export "written") (result externref externref)
    i32.const 1 call $read
    i32.const 1 table.get $slots)
  (func $same (param externref) (result i32)
    local.get 0 any.convert_extern ref.cast (ref eq)
    global.get $seed any.convert_extern ref.cast (ref eq) ref.eq)
  (func (export "exchange") (result i32 i32 i32)
    i32.const 0 call $read call $same
    i32.const 1 call $read ref.is_null
    global.get $seed call $write
    i32.const 1 table.get $slots call $same))
(assert_return (invoke "exchange") (i32.const 1) (i32.const 1) (i32.const 1))
;; The initializer uses an externalized Wasm struct, so also exchange an opaque host value.
(assert_return (invoke "write" (ref.extern 3)))
(assert_return (invoke "written") (ref.extern 3) (ref.extern 3))
WAST
  done

  for module in cells cells-rebuilt; do
    echo '(module (global (export "seed") i32 i32.const -21)) (register "host")'
    binary_module "$module"
    cat <<'WAST'
(register "provider")
(module
  (import "provider" "cells" (table $cells 3 i31ref))
  (func (export "values") (result i32 i32 i32)
    i32.const 0 table.get $cells i31.get_s
    i32.const 1 table.get $cells i31.get_s
    i32.const 2 table.get $cells ref.is_null))
(assert_return (invoke "values") (i32.const -42) (i32.const 0) (i32.const 1))
WAST
  done
} >>"$work/check.wast"

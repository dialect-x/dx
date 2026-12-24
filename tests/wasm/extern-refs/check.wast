(assert_return (invoke "initial") (i32.const 1))
(assert_trap (invoke "missing") "null reference")
(assert_return (invoke "values") (i32.const 1))
(assert_return (invoke "round-trip" (ref.extern 37)) (ref.extern 37))
(assert_return (invoke "copies") (i32.const 1))
(assert_trap (invoke "past") "out of bounds table access")
(assert_trap (invoke "negative") "out of bounds table access")
(assert_trap (invoke "overrun") "out of bounds table access")
(assert_return (invoke "growth") (i32.const 1))
(assert_return (invoke "segments") (i32.const 1))
(assert_trap (invoke "dropped") "out of bounds table access")

;; A caller that might supply null cannot link against the non-null parameter.
(assert_unlinkable
  (module (import "value" "identity" (func (param externref) (result (ref extern)))))
  "incompatible import type")

;; Supply an incompatible table and a host callback that can return null.
(module
  (import "host" "seed" (global (ref extern)))
  (export "seed" (global 0))
  (table (export "shared") 2 4 funcref)
  (func (export "echo") (param (ref extern)) (result externref) ref.null extern)
  (func (export "maybe") (param externref) (result externref) local.get 0))
(register "host")

(register "steps")
(module
  (type $step (sub (func (param i32) (result i32))))
  (type $final (func (param i32) (result i32)))
  (import "steps" "step" (func $step (type $step)))
  (import "steps" "callback" (func $callback (result (ref $step))))
  (import "steps" "plain" (func $plain (type $final)))
  (func (export "run") (result i32)
    i32.const 40 call $plain call $step call $callback call_ref $step))
(assert_return (invoke "run") (i32.const 42))

;; Substitute the final function for the open import.
(assert_unlinkable
  (module
    (type $step (sub (func (param i32) (result i32))))
    (import "steps" "plain" (func (type $step))))
  "incompatible import type")

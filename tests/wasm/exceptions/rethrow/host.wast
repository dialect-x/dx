;; Replay the saved reference without interpreting its tag or reconstructing its payload.
(module
  (tag (export "foreign-tag") (param i64))
  (global $saved (mut exnref) (ref.null exn))
  (func (export "save") (param (ref exn)) local.get 0 global.set $saved)
  (func (export "fail") (export "foreign") (result i32) global.get $saved throw_ref))
(register "host")
(register "replay")

;; Expose the same exception through an import with an i64 result.
(module
  (import "replay" "fail" (func $fail (result i32)))
  (tag (export "problem") (param i32 i64))
  (func (export "fail") (result i64) call $fail i64.extend_i32_s))
(register "host")

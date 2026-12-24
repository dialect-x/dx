;; Use the dX boolean signature while supplying an unnormalized host integer.
(module
  (rec (type $flag (func (param i32) (result i32))) (type (func (param i32 i64))))
  (import "trace" "flag" (func $raw (param i32) (result i32)))
  (import "trace" "record" (func $record (param i32)))
  (import "trace" "mark" (func $mark (param i32) (result i32)))
  (export "mark" (func $mark))
  (export "record" (func $record))
  (func (export "flag") (type $flag) local.get 0 call $raw))
(register "host")

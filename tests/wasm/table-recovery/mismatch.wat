(module
  (type $a (func (param i32) (result i32)))
  (type $b (func (param i32) (result i64)))
  (import "env" "tick" (func $tick (type $a)))
  (table 1 (ref $a) (ref.func $tick))
  (func (export "mismatch") (param i32) (result i64)
    i32.const 5 call $tick local.get 0 call $tick call_indirect (type $b)))

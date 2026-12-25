(module
  (type $step (func (param i32) (result i32)))
  (import "env" "unused" (global i32))
  (import "env" "seed" (global (ref $step)))
  (table $slots 2 (ref null $step) (global.get 1))
  (func (export "read") (param i32) (result i32)
    i32.const 12 local.get 0 table.get $slots call_ref $step))

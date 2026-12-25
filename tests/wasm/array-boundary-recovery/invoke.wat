(module
  (type $padding (array (mut f64)))
  (type $step (func (param i32) (result i32)))
  (type $hooks (array (mut (ref null $step))))
  (import "hooks" "get" (func $get (result (ref $hooks))))
  (func (export "run") (param i32) (result i32)
    i32.const 21 call $get local.get 0 array.get $hooks call_ref $step))

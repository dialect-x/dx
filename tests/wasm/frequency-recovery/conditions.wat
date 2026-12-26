(module
  (import "m" "g" (global i32))
  (import "m" "f" (func (param i32) (result i32)))
  (func (export "plain") (param i32) (result i32)
    local.get 0 if (result i32) i32.const 0 else i32.const 1 end
    if (result i32) i32.const 22 else i32.const 33 end)
  (func (export "run") (param i32) (result i32)
    local.get 0 if (result i32) i32.const 0 else i32.const 1 end
    if (result i32) i32.const 22 else i32.const 33 end))

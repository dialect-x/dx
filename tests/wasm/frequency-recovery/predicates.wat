(module
  (func (export "numeric") (param i32 i32) (result i32)
    local.get 0 local.get 1 i32.eq if (result i32) i32.const 1 else i32.const 0 end)
  (func (export "reference") (param eqref eqref) (result i32)
    local.get 0 local.get 1 ref.eq if (result i32) i32.const 1 else i32.const 0 end)
  (func (export "ordinary") (param i32) (result i32)
    local.get 0 if (result i32) i32.const 1 else i32.const 0 end)
  (func (export "reversed") (param i32) (result i32)
    local.get 0 i32.eqz if (result i32) i32.const 0 else i32.const 1 end))

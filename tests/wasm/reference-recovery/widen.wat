(module
  (func (export "object") (param anyref i32) (result anyref)
    local.get 0 local.get 1
    if (param anyref) (result anyref) drop ref.null any end)
  (func (export "widen") (param i32 i32) (result anyref)
    local.get 0 ref.i31 local.get 1
    if (param anyref) (result anyref) drop ref.null any end))

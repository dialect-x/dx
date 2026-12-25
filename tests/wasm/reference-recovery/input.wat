(module
  (type $produce (func (result externref)))
  (import "env" "source" (func $source (result externref)))
  (import "env" "flag" (func $flag (result i32)))
  (func (export "external") (result externref)
    call $source call $flag
    if (param externref) (result externref) drop call $source end)
  (func (export "callback") (param funcref i32) (result funcref)
    local.get 0 local.get 1
    if (param funcref) (result funcref) drop ref.null func end)
  (func (export "typed") (param (ref null $produce) i32) (result (ref null $produce))
    local.get 0 local.get 1
    if (param (ref null $produce)) (result (ref null $produce)) drop ref.null $produce end)
  (func (export "again") (param externref externref i32) (result externref)
    local.get 0
    loop (param externref) (result externref)
      local.get 2
      if (param externref) (result externref)
        drop i32.const 0 local.set 2 local.get 1 br 1
      end
    end)
  (func (export "mixed") (param externref i32 i32) (result externref)
    local.get 0 local.get 1 local.get 2
    if (param externref i32) (result externref)
      drop
    else
      drop drop ref.null extern
    end))

(module
  (func (export "maybe") (param (ref i31)) (result i31ref)
    local.get 0 ref.null i31 local.get 0 i31.get_s select (result i31ref))
  (func (export "present") (param i31ref) (result (ref i31))
    local.get 0 ref.is_null
    if (result (ref i31))
      i32.const 7 ref.i31
    else
      local.get 0 ref.as_non_null
    end))
(register "integer")

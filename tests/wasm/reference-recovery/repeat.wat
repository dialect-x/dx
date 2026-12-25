(module (func (export "repeat") (result anyref)
  ref.null eq
  loop $again (param eqref) (result anyref)
    ref.is_null
    if
      i32.const 9 ref.i31 i32.const 0 br_table $again 2
    end
    i32.const 13 ref.i31 i32.const 1 br_table $again 1
  end))

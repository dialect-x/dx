(module (func (export "mixed") (param i32) (result i32 anyref)
  block $outer (result i32 anyref)
    block $inner (result i32 (ref i31))
      i32.const 3 i32.const 12 ref.i31 local.get 0 br_table $inner $outer
    end
    drop i32.const 4 i32.add ref.null any
  end))

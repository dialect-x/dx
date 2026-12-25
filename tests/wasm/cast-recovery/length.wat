(module
  (func (export "length") (param eqref) (result i32)
    local.get 0 ref.cast (ref null array) array.len)
  (func (export "dropLength") (param arrayref) (result i32)
    local.get 0 array.len drop i32.const 42))

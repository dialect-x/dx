(module
  (func (export "permute") (param i32) (result v128)
    v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15
    v128.const i8x16 15 0 3 3 1 2 12 5 11 14 7 13 10 4 6 9
    i8x16.relaxed_swizzle))

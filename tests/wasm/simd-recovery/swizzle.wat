(module
  (func (export "permute") (param i32) (result v128)
    v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15
    v128.const i8x16 31 0 1 16 17 2 15 30 11 5 22 3 4 4 5 6
    i8x16.swizzle))

(module
  (func (export "permute") (param i32) (result v128)
    v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15
    v128.const i8x16 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31
    i8x16.shuffle 31 0 1 16 17 2 15 30 11 5 22 3 4 4 5 6))

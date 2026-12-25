(module
  (func (export "not") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.not)
  (func (export "and") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 -1 0 17 34 v128.and)
  (func (export "andnot") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 -1 0 17 34 v128.andnot)
  (func (export "or") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 -1 0 17 34 v128.or)
  (func (export "xor") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 -1 0 17 34 v128.xor)
  (func (export "bitselect") (param i32) (result v128) v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 -1 0 17 34 v128.const i32x4 0x55555555 -1 0 0xaaaaaaaa v128.bitselect)
  (func (export "any") (param i32) (result i32)
    v128.const i32x4 0x08040201 -1 0 17 v128.const i32x4 0 0 0 0 local.get 0 select v128.any_true))

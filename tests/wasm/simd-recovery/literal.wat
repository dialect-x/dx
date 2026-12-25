(module
  (global $saved (mut v128) (v128.const i32x4 -1 -1 -1 -1))
  (func $id (param v128) (result v128) local.get 0)
  (func (export "choose") (param i32) (result v128) (local v128)
    v128.const i8x16 255 128 0 11 1 127 253 12 5 6 7 8 9 10 11 254 call $id local.get 1 local.get 0 select (result v128))
  (func (export "swap") (param i32) (result v128)
    global.get $saved v128.const i8x16 255 128 0 11 1 127 253 12 5 6 7 8 9 10 11 254 global.set $saved))

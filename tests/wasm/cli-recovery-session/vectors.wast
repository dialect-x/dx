(module
  (import "indirect" "memory" (memory $via 1))
  (import "indirect" "read" (func $read))
  (import "indirect" "write" (func $write))
  (import "direct" "memory" (memory $source 1))
  (import "direct" "read" (func $inspect))
  (func (export "before") (result v128 v128)
    call $read
    i32.const 0 v128.load $via
    i32.const 16 v128.load $via)
  (func (export "replace") (param v128) (result v128 v128)
    i32.const 32 local.get 0 v128.store $via call $write
    call $inspect
    i32.const 0 v128.load $source
    i32.const 16 v128.load $source))
(assert_return (invoke "before")
  (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254)
  (v128.const i8x16 254 14 13 12 9 10 11 8 7 6 0 4 3 128 1 255))
(assert_return (invoke "replace" (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254))
  (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254)
  (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254))
(assert_return (invoke "replace" (v128.const i8x16 254 14 13 12 9 10 11 8 7 6 0 4 3 128 1 255))
  (v128.const i8x16 255 1 128 3 4 0 6 7 8 11 10 9 12 13 14 254)
  (v128.const i8x16 254 14 13 12 9 10 11 8 7 6 0 4 3 128 1 255))

(module
  (type $s (struct (field i32) (field i64) (field f32) (field f64) (field v128)))
  (type $empty (struct))
  (import "env" "tick" (func $tick (param i32) (result i32)))
  (func (export "order") (result i32)
    i32.const 1 call $tick i32.const 2 call $tick i64.extend_i32_s
    i32.const 3 call $tick f32.convert_i32_s i32.const 4 call $tick f64.convert_i32_s
    i32.const 5 call $tick i32x4.splat struct.new $s struct.get $s 0)
  (func (export "bits") (result i64)
    i32.const 42 i64.const -3 f32.const -0 f64.const -nan:0x8123456789abc
    v128.const i32x4 1 2 3 4 struct.new $s struct.get $s 3 i64.reinterpret_f64)
  (func (export "default") (result i32)
    struct.new_default $s struct.get $s 4 v128.any_true)
  (func (export "saved") (result i64) (local (ref null $s))
    i32.const 1 i64.const -11 f32.const 2 f64.const 3 v128.const i32x4 0 1 2 3
    struct.new $s local.set 0 local.get 0 struct.get $s 1)
  (func (export "same") (result i32) (local (ref $s))
    struct.new_default $s local.tee 0 local.get 0 ref.eq)
  (func (export "distinct") (result i32)
    struct.new $empty struct.new $empty ref.eq)
  (func (export "erase") (result structref) struct.new_default $s)
  (func (export "null") (result f32) ref.null $s struct.get $s 2)
  (func (export "trap") (result i32)
    i32.const 1 call $tick i64.const 0 f32.const 1 f64.const 2
    i32.const 1 i32.const 0 i32.div_s i32x4.splat struct.new $s struct.get $s 0))

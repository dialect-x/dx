i=0
while read -r result failure at body; do
  name=bad-$i
  printf '(module (func (export "bad") (result %s) %s))\n' "$result" "$body" |
    wasm-tools parse - -o "$work/$name.wasm"
  case $failure in
    type) message='unsupported operand type' ;;
    missing) message='missing operand' ;;
    *) exit 1 ;;
  esac
  bad_vector "$name" bad "$message at instruction $at"
  i=$((i+1))
done <<'ROWS'
v128 type 1 i32.const 0 i8x16.abs
v128 missing 1 v128.const i32x4 0 0 0 0 i16x8.add_sat_u
v128 type 2 v128.const i32x4 0 0 0 0 i32.const 0 i32x4.mul
v128 type 2 v128.const i32x4 0 0 0 0 i64.const 0 i64x2.shl
v128 type 2 i32.const 0 i32.const 0 i16x8.shr_u
i32 missing 0 i8x16.bitmask
v128 type 2 v128.const i32x4 0 0 0 0 i32x4.all_true
v128 missing 2 v128.const i32x4 0 0 0 0 v128.const i32x4 0 0 0 0 f32x4.relaxed_madd
v128 type 2 v128.const i32x4 0 0 0 0 i32.const 0 i32x4.lt_u
v128 missing 1 v128.const i32x4 0 0 0 0 f64x2.eq
i32 type 1 i32.const 0 i8x16.extract_lane_s 0
i64 missing 0 i64x2.extract_lane 1
v128 missing 1 v128.const i32x4 0 0 0 0 f32x4.replace_lane 1
v128 type 2 v128.const i32x4 0 0 0 0 i32.const 0 f32x4.replace_lane 1
v128 type 2 i32.const 0 i32.const 0 i16x8.replace_lane 1
i32 type 1 i32.const 1 v128.any_true
v128 missing 1 v128.const i32x4 0 0 0 0 v128.and
v128 type 3 v128.const i32x4 0 0 0 0 v128.const i32x4 0 0 0 0 i32.const 1 v128.bitselect
i32 type 2 v128.const i32x4 0 0 0 0 i32.const 1 i32.add
v128 type 1 i32.const 0
i32 type 1 v128.const i32x4 0 0 0 0
ROWS

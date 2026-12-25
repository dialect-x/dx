wasm-tools parse "$fixtures/conversions.wat" -o "$work/conversions.wasm"
check_exports conversions bits32 bits64 narrow widen both
for module in conversions conversions-rebuilt; do
  binary_module "$module"
  for bits in 0 0x80000000 1 0x7f800001 0xffc00001; do
    echo "(assert_return (invoke \"bits32\" (i32.const $bits)) (i32.const $bits))"
  done
  for bits in 0 0x8000000000000000 1 0x7ff0000000000001 0xfff8000000000002; do
    echo "(assert_return (invoke \"bits64\" (i64.const $bits)) (i64.const $bits))"
  done

  # The second column is the rounded f32 value, also used as the input for widening.
  while read -r input rounded; do
    cat <<WAST
(assert_return (invoke "narrow" (f64.const $input)) (f32.const $rounded))
(assert_return (invoke "widen" (f32.const $rounded)) (f64.const $rounded))
(assert_return (invoke "both" (f64.const $input)) (f64.const $rounded))
WAST
  done <<'CASES'
0 0
-0 -0
0x1.000001p0 1
0x1.000003p0 0x1.000004p0
0x1p-149 0x1p-149
-0x1p-150 -0
0x3p-150 0x1p-148
0x1.fffffep127 0x1.fffffep127
0x1p128 inf
-0x1p128 -inf
inf inf
-inf -inf
CASES
  cat <<'WAST'
(assert_return (invoke "narrow" (f64.const nan)) (f32.const nan:arithmetic))
(assert_return (invoke "widen" (f32.const nan)) (f64.const nan:arithmetic))
(assert_return (invoke "both" (f64.const nan)) (f64.const nan:arithmetic))
WAST
done >>"$work/check.wast"

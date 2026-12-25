for width in 32 64; do
  f=f$width
  {
    echo '(module'
    for i in i32 i64; do
      for mode in s u; do
        echo "  (func (export \"$i$mode\") (param $i) (result $f) local.get 0 $f.convert_${i}_$mode)"
      done
    done
    echo ')'
  } | wasm-tools parse - -o "$work/integer-$width.wasm"
  check_exports "integer-$width" i32s i32u i64s i64u

  for suffix in '' -rebuilt; do
    binary_module "integer-$width$suffix"
    # WAST rounds each integer literal to the destination precision.
    while read -r input unsigned; do
      cat <<WAST
(assert_return (invoke "i32s" (i32.const $input)) ($f.const $input))
(assert_return (invoke "i32u" (i32.const $input)) ($f.const $unsigned))
WAST
    done <<'CASES'
0 0
-1 4294967295
-2147483648 2147483648
2147483647 2147483647
16777217 16777217
16777219 16777219
CASES
  done >>"$work/check.wast"
done

if [[ $kind == --adapter ]]; then
  cp "$fixtures/rounding.dx" "$work/"
  compile_fixture --command rounding.dx std/*.dx >"$work/rounding.wasm"
else
  build_driver "$group/rounding"
fi
for suffix in '' -rebuilt; do
  "${engine[@]}" --preload "single=$work/integer-32$suffix.wasm" \
    --preload "double=$work/integer-64$suffix.wasm" "$work/rounding.wasm"
done

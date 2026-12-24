fixture=tests/wasm/global-initializers
cp "$fixture/main.dx" "$work/"
if [[ $group == "$suite" ]]; then echo '(module/exports explicit)' >>"$work/main.dx"; fi
sed 's|i64/\*|i64/mul|g' "$work/main.dx" >"$work/named.dx"
sed -e 's|(memory heap 1)|(type/alias/private Index i32/T) (memory heap 1)|' \
  -e 's|(\* (global/get base) 4)|(as Index (* (global/get base) (as Index 4)))|' \
  -e 's|(elements slots (global/get base)|(elements slots (as Index (global/get base))|' \
  "$work/main.dx" >"$work/annotated.dx"
grep -Fq 'i64/mul' "$work/named.dx"
grep -Fq '(as Index 4)' "$work/annotated.dx"
grep -Fq '(elements slots (as Index' "$work/annotated.dx"
if [[ $kind == --adapter ]]; then
  for name in main named annotated; do compile_provider "$name"; done
else
  compile_batch main named annotated
fi
cmp "$work/main.wasm" "$work/named.wasm"
cmp "$work/main.wasm" "$work/annotated.wasm"
build_driver global-initializers/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"

# The expected value is (3 - seed) * (seed + 1) modulo 2^64.
{
  binary_module main 'definition $source'
  while read -r seed expected; do
    cat <<EOF
(module
  (global (export "offset") i32 (i32.const 2))
  (global (export "seed") i64 (i64.const $seed))
  (global (export "small") f32 (f32.const -0))
  (global (export "big") f64 (f64.const 0x1.0000000000001p0)))
(register "host")
(module instance \$client \$source)
(assert_return (get \$client "work") (i64.const $expected))
EOF
    cat "$fixture/check.wast"
  done <<'CASES'
0 3
-2 -5
9007199254740993 4
9223372036854775807 0
-9223372036854775808 3
CASES
} >"$work/initializers.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/initializers.wast"

# The upstream file pairs each valid module with assertions before the malformed input cases.
literal_fixture=tests/fixtures/wasm-spec/float-literals.wast
sed -n '/^(module$/,/^)/p' "$literal_fixture" >"$work/literals.wat"
sed -n '/^(module binary/,/^)/p' "$literal_fixture" >"$work/binary.wat"
sed '/^(module binary/,$d' "$literal_fixture" | sed -n '/^(assert_return/p' >"$work/literals.assert"
sed -n '/^(module binary/,/^(assert_malformed/{ /^(assert_return/p; }' "$literal_fixture" >"$work/binary.assert"

# Check coverage independently of assertion order and retain declaration order for the binaries.
sed -n 's/^  (func (export "\([^"]*\)".*/\1/p' "$work/literals.wat" >"$work/literals.names"
echo 4294967249 >"$work/binary.names"
for name in literals binary; do
  read_fixture_names "$work/$name.names"
  test "${#fixture_names[@]}" -gt 0
  sort "$work/$name.names" >"$work/$name.expected"
  sed -n 's/^(assert_return (invoke "\([^"]*\)".*/\1/p' "$work/$name.assert" | sort >"$work/$name.actual"
  diff -u "$work/$name.expected" "$work/$name.actual"
  wasm-tools parse "$work/$name.wat" -o "$work/$name.wasm"
  check_exports "$name" "${fixture_names[@]}"
  for module in "$name" "$name-rebuilt"; do
    binary_module "$module"
    cat "$work/$name.assert"
  done >>"$work/check.wast"
done

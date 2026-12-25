# Feed the legacy encoding to the reader and use standard exceptions for Wasmtime execution.
wasm-tools parse "$fixtures/legacy.wat" -o "$work/legacy.wasm"
recover_module legacy legacy-rebuilt
recover_module legacy legacy-selected choose

inspect exports legacy.wasm choose nested escape
inspect exports legacy-rebuilt.wasm choose nested escape
inspect exports legacy-selected.wasm choose

wasm-tools parse "$fixtures/legacy-reference.wat" -o "$work/legacy-reference.wasm"
inspect exports legacy-reference.wasm choose nested escape
legacy_modules=(legacy-reference legacy-rebuilt legacy-selected)
if command -v wasm-opt >/dev/null && [[ $(wasm-opt --help) == *--translate-to-exnref* ]]; then
  wasm-opt "$work/legacy.wasm" --enable-multivalue --enable-exception-handling --enable-reference-types \
    --translate-to-exnref -o "$work/legacy-translated.wasm"
  inspect exports legacy-translated.wasm choose nested escape
  legacy_modules=(legacy-translated "${legacy_modules[@]}")
fi

# An unmatched Wasm tag supplies the catch-all case in Wasmtime.
for module in "${legacy_modules[@]}"; do
  {
    cat "$fixtures/legacy-host.wast"
    binary_module "$module" '$subject'
    cat "$fixtures/legacy.wast"
    if [[ $module != legacy-selected ]]; then
      echo '(assert_return (invoke $subject "nested") (i32.const 42))'
      echo '(assert_return (invoke $subject "escape") (i32.const 42))'
    fi
  } >>"$work/check.wast"
done

source "$work/recovery.sh"
pending=()
for family in array record field; do
  wasm-tools parse "$fixtures/$family.wat" -o "$work/$family.wasm"
  cp "$work/$family.wasm" "$work/$family-bad.wasm"
  case $family in
    array) name=matches ;;
    record) name=make ;;
    field) name=cross ;;
  esac
  # Truncate the second name in a field map or a type map.
  if [[ $family == field ]]; then
    printf '\000\016\004name\012\007\001\000\002\000\001A\001' >>"$work/$family-bad.wasm"
  else
    printf '\000\014\004name\004\005\002\000\001A\001' >>"$work/$family-bad.wasm"
  fi
  recover_source "$family" "$family-rebuilt"
  recover_source "$family" "$family-selected" "$name"
  recover_source "$family-bad" "$family-fallback"
  pending+=("$family-rebuilt" "$family-selected" "$family-fallback")
done
build_checker
"${engine[@]}" --dir "$work::." "$work/check.wasm"
compile_recovered "${pending[@]}"
recover_module array-rebuilt array-repeated
{
  binary_module array-selected
  echo '(register "selected")'
  for family in array record; do
    readers=("$family" "$family-rebuilt" "$family-fallback")
    if [[ $family == array ]]; then readers+=(array-repeated); fi
    makers=("${readers[@]}")
    if [[ $family == record ]]; then makers+=(record-selected); fi
    for module in "${makers[@]}"; do
      binary_module "$module" "\$$module"
    done
    for maker in "${makers[@]}"; do
      echo "(register \"maker\" \$$maker)"
      for reader in "${readers[@]}"; do
        echo "(register \"reader\" \$$reader)"
        cat "$fixtures/$family.wast"
      done
    done
  done
  for module in field field-rebuilt field-selected field-fallback; do
    binary_module "$module"
    echo '(assert_return (invoke "cross" (i32.const 40)) (i32.const 42))'
    if [[ $module != field-selected ]]; then
      echo '(assert_return (invoke "packed") (i32.const -1))'
    fi
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"

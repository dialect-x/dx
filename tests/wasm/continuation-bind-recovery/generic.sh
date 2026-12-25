cases=(direct specialize slots immediate prefix handlers)
for name in "${cases[@]}"; do cp "$fixtures/$name.dx" "$work/"; done
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do compile_provider "$name" std/*.dx; done
else
  compile_batch "${cases[@]}"
fi
for name in "${cases[@]}"; do "${validate_recovery[@]}" "$work/$name.wasm"; done

{
  binary_module direct
  echo '(assert_return (invoke "run") (i64.const 42))'
} >>"$work/check.wast"

check_generic() {
  local name=$1 entry
  shift
  {
    binary_module "$name"
    for entry in "$@"; do
      echo "(assert_return (invoke \"$entry\") (i32.const 42))"
    done
  } >>"$work/check.wast"
}

check_generic specialize run
check_generic slots run later
check_generic immediate run scalar result-only empty
wasm-tools print "$work/immediate.wasm" >"$work/immediate.wat"
"${engine[@]}" --dir "$work::." "$work/check.wasm" immediate immediate.wat

check_generic prefix partial independent full empty
echo '(assert_trap (invoke "twice") "continuation already consumed")' >>"$work/check.wast"
wasm-tools print "$work/prefix.wasm" >"$work/prefix.wat"
grep -Fq 'cont.bind ' "$work/prefix.wat"

# Binding preserves both result slots and executes the callback once.
wasm-tools parse "$fixtures/split.wat" -o "$work/split.wasm"
"${validate_recovery[@]}" "$work/split.wasm"
recover_module split split-1 run
for name in split split-1; do
  binary_module "$name"
  echo '(assert_return (invoke "run") (i32.const 42))'
done >>"$work/check.wast"

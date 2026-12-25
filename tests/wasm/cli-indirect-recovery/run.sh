# Compare both dispatch signatures before and after recovering the chosen exports.
build_checker
wasm-tools parse "tests/wasm/$group/input.wat" -o "$work/original.wasm"
"${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry recover.dx build >"$work/recover.wasm"
assert_slot() {
  local name=$1 slot=$2
  printf '(assert_return (invoke "%s" (i32.const %d)) (i32.const %d))\n' "$name" "$slot" "$((41+slot))"
  printf '(assert_trap (invoke "%s" (i32.const %d)) "indirect call type mismatch")\n' "$name" "$((1-slot))"
  printf '(assert_trap (invoke "%s" (i32.const 2)) "out of bounds table access")\n' "$name"
}
for choice in all named ordinary; do
  labels=()
  if [[ $choice != all ]]; then labels=("$choice"); fi
  "${engine[@]}" "$work/recover.wasm" "${labels[@]}" <"$work/original.wasm" >"$work/$choice.dx"
  compile_fixture "$choice.dx" >"$work/$choice.wasm"
  for file in original "$choice"; do
    binary_module "$file"
    if [[ $choice != ordinary ]]; then assert_slot named 0; fi
    if [[ $choice != named ]]; then assert_slot ordinary 1; fi
  done >>"$work/check.wast"
done
"${engine[@]}" --dir "$work::." "$work/check.wasm"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/check.wast"

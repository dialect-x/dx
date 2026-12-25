for name in suspended zero; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  "${validate_recovery[@]}" "$work/$name.wasm"
done
recover_module suspended suspended-1
recover_module zero zero-1 run empty missing
grep -Fq '(ref/values ' "$work/zero-1.dx"
grep -Fq '(FnRef [])' "$work/zero-1.dx"
grep -Fq '(cont/T [])' "$work/zero-1.dx"

"${engine[@]}" --dir "$work::." "$work/check.wasm" handlers suspended-1.wasm recovered
"${engine[@]}" --dir "$work::." "$work/check.wasm" handlers handlers.wasm direct

for suffix in '' -1; do
  # Returning from the handler skips the increment, while resuming commits it exactly once.
  binary_module "suspended$suffix"
  cat <<'WAST'
(assert_return (invoke "finish") (i32.const 42))
(assert_return (invoke "continue") (i32.const 42))
(assert_return (invoke "finish") (i32.const 41))
(assert_trap (invoke "reuse") "continuation already consumed")
(assert_return (invoke "finish") (i32.const 40))
WAST
  binary_module "zero$suffix"
  cat <<'WAST'
(assert_return (invoke "run") (i32.const 42))
(assert_return (invoke "run") (i32.const 82))
(assert_trap (invoke "empty") "null reference")
(assert_trap (invoke "missing") "null reference")
WAST
done >>"$work/check.wast"

{
  binary_module handlers
  cat <<'WAST'
(assert_return (invoke "replace") (i32.const 42))
(assert_return (invoke "resume") (i32.const 42))
(assert_return (invoke "exit") (i32.const 42))
(assert_return (invoke "replace") (i32.const 40))
WAST
} >>"$work/check.wast"

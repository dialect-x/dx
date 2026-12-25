wasm-tools parse - -o "$work/shared.wasm" <<'WAT'
(module
  (global $count (mut i32) (i32.const 5))
  (func $bump (param i32) (result i32)
    (global.set $count (i32.add (global.get $count) (local.get 0)))
    (global.get $count))
  (func $one (export "one") (export "uno") (result i32) (call $bump (i32.const 1)))
  (func (export "two") (result i32) (call $bump (i32.const 2)))
  (func $init (drop (call $bump (i32.const 3)))) (start $init)
  (func (export "unused") unreachable))
WAT
status=0
"${engine[@]}" "$work/recover.wasm" two absent <"$work/shared.wasm" >"$work/missing.out" 2>"$work/missing.err" || status=$?
[[ $status == 1 && ! -s $work/missing.out ]]
echo 'unknown export absent' | cmp - "$work/missing.err"

recover_module shared shared-rebuilt two uno one two
inspect shared.wasm shared-rebuilt.wasm two uno one
[[ $(grep -Fo '(fn/private ' "$work/shared-rebuilt.dx" | wc -l) -eq 4 ]]
[[ $(grep -Fo '(global (mut ' "$work/shared-rebuilt.dx" | wc -l) -eq 1 ]]
for module in shared shared-rebuilt; do
  inspect aliases "$module.wasm"
  {
    binary_module "$module"
    cat <<'WAST'
(assert_return (invoke "two") (i32.const 10))
(assert_return (invoke "uno") (i32.const 11))
(assert_return (invoke "one") (i32.const 12))
(assert_return (invoke "two") (i32.const 14))
WAST
  } >>"$work/check.wast"
done

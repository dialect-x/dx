source "$work/recovery.sh"
build_checker
wasm-tools parse "$fixtures/values.wat" -o "$work/values.wasm"
recover_module values values-rebuilt

for module in values values-rebuilt; do
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$module.wasm" read direct indirect tail relay middle local
  {
    cat <<'WAST'
(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "read") (result i32 i64 i32)
    (global.set $calls (i32.add (global.get $calls) (i32.const 1)))
    i32.const -7 i64.const 9007199254740993 i32.const 42))
(register "host")
WAST
    binary_module "$module"
    calls=0
    for name in read direct indirect tail relay; do
      calls=$((calls + 1))
      echo "(assert_return (invoke \"$name\") (i32.const -7) (i64.const 9007199254740993) (i32.const 42))"
      echo "(assert_return (get \$host \"calls\") (i32.const $calls))"
    done
    cat <<'WAST'
(assert_return (invoke "middle") (i64.const 9007199254740993))
(assert_return (get $host "calls") (i32.const 6))
(assert_return (invoke "local") (f32.const 1.5) (i32.const 2) (i64.const 3) (f64.const 4.5))
(assert_return (get $host "calls") (i32.const 6))
WAST
  } >>"$work/check.wast"
done

wasm-tools parse "$fixtures/mixed.wat" -o "$work/mixed.wasm"
recover_module mixed mixed-rebuilt direct tail reversed
for module in mixed mixed-rebuilt; do
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$module.wasm" direct tail reversed
  {
    cat <<'WAST'
(module $host
  (global $calls (export "calls") (mut i32) (i32.const 0))
  (func (export "observe")
    (global.set $calls (i32.add (global.get $calls) (i32.const 1)))))
(register "host")
WAST
    binary_module "$module"
    cat <<'WAST'
(assert_return (invoke "direct") (i32.const -17) (i64.const 9007199254740993))
(assert_return (get $host "calls") (i32.const 1))
(assert_return (invoke "tail") (i32.const -17) (i64.const 9007199254740993))
(assert_return (get $host "calls") (i32.const 2))
(assert_return (invoke "reversed") (i64.const 9007199254740993) (i32.const 19))
(assert_return (get $host "calls") (i32.const 3))
WAST
  } >>"$work/check.wast"
done
wasm-tools parse "$fixtures/protected.wat" -o "$work/protected.wasm"
recover_module protected protected-rebuilt
for module in protected protected-rebuilt; do
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$module.wasm" step ordinary direct dynamic many mixed
  {
    cat "$fixtures/protected-host.wast"
    binary_module "$module" '$subject'
    cat "$fixtures/protected.wast"
    index=0
    for value in 2 2 0 1 1 2 8 2 8 2 8 2 2; do
      printf '(assert_return (invoke $host "argument" (i32.const %d)) (i32.const %d))\n' "$index" "$value"
      index=$((index + 1))
    done
    cat <<'WAST'
(assert_return (invoke "distinct" (i32.const 1)) (i32.const 18))
(assert_return (get $host "calls") (i32.const 13))
(assert_return (invoke "distinct" (i32.const 0)) (i32.const 9))
(assert_return (get $host "calls") (i32.const 14))
WAST
  } >>"$work/check.wast"
done
wasmtime wast -W tail-call=y,function-references=y,exceptions=y "$work/check.wast"

wrong_tail() {
  local name=tail-$1
  wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  echo 'unsupported function signature or mismatched tail call results' | cmp - "$work/$name.err"
}
wrong_tail triple <<'WAT'
(module
  (func $three (result i32 i64 i32) i32.const 1 i64.const 2 i32.const 3)
  (func (export "bad") (result i32 f64 i32) return_call $three))
WAT
wrong_tail pair <<'WAT'
(module
  (func $pair (result i32 i64) i32.const 1 i64.const 2)
  (func (export "bad") (result i32 i32) return_call $pair))
WAT
wrong_tail reversed <<'WAT'
(module
  (func $pair (result f32 f64) f32.const 1 f64.const 2)
  (func (export "bad") (result f64 f32) return_call $pair))
WAT

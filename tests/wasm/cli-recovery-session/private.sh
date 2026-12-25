wasm-tools parse - -o "$work/private.wasm" <<'WAT'
(module
  (rec)
  (import "host" "visit" (func $visit (param i32)))
  (func $visible (export "answer") (result i32) i32.const 42)
  (func $unused (param $value i32) (result i32 i64)
    local.get $value call $visit
    local.get $value call $twice i64.const -9007199254740993)
  (func $twice (param $n i32) (result i32) local.get $n local.get $n i32.add)
  (func $idle (call $visit (i32.const 0))))
WAT
"${engine[@]}" "$work/recover.wasm" <"$work/private.wasm" >"$work/private.dx"
for symbol in visible unused twice idle; do
  [[ $(grep -Fo "(fn/private $symbol " "$work/private.dx" | wc -l) -eq 1 ]]
done
grep -Fq '(fn/private unused [(value i32/T)]' "$work/private.dx"
grep -Fq '(import std/pair)' "$work/private.dx"
"${engine[@]}" "$work/recover.wasm" answer <"$work/private.wasm" >"$work/answer-only.dx"
if grep -Eq 'fn/private (unused|twice|idle) ' "$work/answer-only.dx"; then exit 1; fi

# Expose the private functions only in the second revision of the same entry.
compile_edit private --pair-functions answer
{
  cat "$work/private.dx"
  printf '\n(export/values "probe" unused) (export/values "idle" idle)'
} >"$work/probe.dx"
compile_edit probe --pair-functions answer probe idle
{
  cat <<'WAST'
(module $visits
  (global $count (mut i32) i32.const 0)
  (global $last (mut i32) i32.const -1)
  (func (export "visit") (param i32)
    global.get $count i32.const 1 i32.add global.set $count
    local.get 0 global.set $last)
  (func (export "state") (result i32 i32) global.get $count global.get $last))
(register "host")
WAST
  binary_module private-rebuilt
  echo '(assert_return (invoke "answer") (i32.const 42))'
  echo '(assert_return (invoke $visits "state") (i32.const 0) (i32.const -1))'
  binary_module probe-rebuilt
  cat <<'WAST'
(assert_return (invoke "probe" (i32.const 21)) (i32.const 42) (i64.const -9007199254740993))
(assert_return (invoke $visits "state") (i32.const 1) (i32.const 21))
(assert_return (invoke "idle"))
(assert_return (invoke $visits "state") (i32.const 2) (i32.const 0))
WAST
} >>"$work/check.wast"

wasm-tools parse - -o "$work/none.wasm" <<'WAT'
(module (func $hidden (result i64 i32) i64.const 7 i32.const 3))
WAT
"${engine[@]}" "$work/recover.wasm" <"$work/none.wasm" >"$work/none.dx"
grep -Fq '(fn/private hidden ' "$work/none.dx"
compile_edit none --pair-functions

wasm-tools parse - -o "$work/mask.wasm" <<'WAT'
(module (func (export "ok") (result i32) i32.const 42)
  (func $mask (result i32) v128.const i32x4 1 2 3 4 i8x16.bitmask))
WAT
recover_edit mask
grep -Fq '(i8x16/bitmask ' "$work/mask.dx"
binary_module mask-rebuilt >>"$work/check.wast"
echo '(assert_return (invoke "ok") (i32.const 42))' >>"$work/check.wast"
"${engine[@]}" "$work/recover.wasm" ok <"$work/mask.wasm" >"$work/ok-only.dx"
if grep -Fq bitmask "$work/ok-only.dx"; then exit 1; fi

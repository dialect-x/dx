# Keep the same private definitions while exposing the named globals in a second edit.
probe_globals() {
  local name=$1 body=$2 symbol
  shift 2
  printf '(module %s)' "$body" | wasm-tools parse - -o "$work/$name.wasm"
  "${engine[@]}" "$work/recover.wasm" <"$work/$name.wasm" >"$work/$name.dx"
  compile_edit "$name" --empty
  {
    cat "$work/$name.dx"
    for symbol in "$@"; do printf '\n(export "%s" (global %s))' "$symbol" "$symbol"; done
  } >"$work/$name-probe.dx"
  compile_edit "$name-probe"
  {
    printf '(module %s' "$body"
    for symbol in "$@"; do printf '\n(export "%s" (global $%s))' "$symbol" "$symbol"; done
    printf ')'
  } | wasm-tools parse - -o "$work/original-$name.wasm"
}

probe_globals globals '
  (import "env" "seed" (global $seed i64))
  (global $base i32 (i32.const 2147483647))
  (global $word (mut i32) (i32.add (global.get $base) (i32.const 1)))
  (global $sum i64 (i64.add (global.get $seed) (i64.const 9007199254740993)))
  (global $copy (mut i64) (global.get $sum))
  (global $negative i64 (i64.const -9223372036854775808))' base word sum copy negative

check_globals() {
  local seed=$1 sum=$2
  echo "(module (global (export \"seed\") i64 i64.const $seed)) (register \"env\")"
  binary_module "$module"
  cat <<WAST
(register "cells")
(assert_return (get "base") (i32.const 2147483647))
(assert_return (get "word") (i32.const -2147483648))
(assert_return (get "sum") (i64.const $sum))
(assert_return (get "copy") (i64.const $sum))
(assert_return (get "negative") (i64.const -9223372036854775808))
(module
  (import "cells" "base" (global i32))
  (import "cells" "word" (global \$word (mut i32)))
  (import "cells" "copy" (global \$copy (mut i64)))
  (import "cells" "sum" (global \$sum i64))
  (func (export "change") (result i64 i32 i64)
    i64.const 42 global.set \$copy
    i32.const 7 global.set \$word
    global.get \$copy global.get \$word global.get \$sum))
(assert_return (invoke "change") (i64.const 42) (i32.const 7) (i64.const $sum))
(assert_unlinkable (module (import "cells" "base" (global (mut i32)))) "incompatible import type")
WAST
}

for module in original-globals globals-probe-rebuilt; do
  check_globals 11 9007199254741004
  check_globals 9223372036854775806 -9214364837600034817
done >>"$work/check.wast"

names=(g0 g1 g2 g3 g4 g5 g6 g7)
probe_globals floats '(global $g0 f32 (f32.const -0))
(global $g1 (mut f64) (f64.const -0))
(global $g2 (mut f32) (f32.const -nan:0x12345))
(global $g3 f64 (f64.const nan:0xabcde12345678))
(global $g4 (mut f32) (f32.const 0x1p-149))
(global $g5 (mut f64) (f64.const -0x1p-1074))
(global $g6 f32 (f32.const 0x1.fffffep127))
(global $g7 (mut f64) (f64.const inf))' "${names[@]}"
"${engine[@]}" "$work/recover.wasm" "${names[@]}" <"$work/original-floats.wasm" >"$work/selected-floats.dx"
compile_edit selected-floats
for module in floats-probe-rebuilt original-floats selected-floats-rebuilt; do
  binary_module "$module"
  cat "$fixtures/floats.wast"
done >>"$work/check.wast"

# Recover hidden definitions first and expose them only in a second edit.
fields='
  (import "env" "memory" (memory 1))
  (import "env" "table" (table 0 funcref))
  (import "env" "tag" (tag))
  (memory $heap 1 2)
  (table $callbacks 1 2 funcref (ref.func $inc))
  (tag $problem (param i32 i64))
  (func $inc (param i32) (result i32) local.get 0 i32.const 1 i32.add)
  (elem declare func $inc)'
printf '(module %s)' "$fields" | wasm-tools parse - -o "$work/fields.wasm"
"${engine[@]}" "$work/recover.wasm" <"$work/fields.wasm" >"$work/fields.dx"
compile_edit fields --empty
{
  cat "$work/fields.dx"
  printf '\n  (export "heap" (memory heap)) (export "callbacks" (table callbacks)) (export "problem" (tag problem))'
} >"$work/fields-probe.dx"
compile_edit fields-probe
printf '(module %s\n  (export "heap" (memory $heap)) (export "callbacks" (table $callbacks)) (export "problem" (tag $problem)))' "$fields" |
  wasm-tools parse - -o "$work/original-probe.wasm"

for name in original-probe fields-probe-rebuilt; do
  echo '(module (memory (export "memory") 1) (table (export "table") 0 funcref) (tag (export "tag")))'
  echo '(register "env")'
  binary_module "$name"
  cat "$fixtures/fields.wast"
done >>"$work/check.wast"

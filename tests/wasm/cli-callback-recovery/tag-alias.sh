wasm-tools parse - -o "$work/alias-tags.wasm" <<'WAT'
(module
  (import "unused" "func" (func))
  (import "events" "notify" (tag $host (param i64)))
  (tag $unused)
  (tag $local (param i32 f32 i64 f64))
  (export "local" (tag $local)) (export "again" (tag $local))
  (export "notify" (tag $host)))
WAT
recover alias-tags alias-tags-rebuilt local notify again
for fragment in '(import/tag host ' '(tag local ' '(export "again" (tag local))'; do
  grep -Fq "$fragment" "$work/alias-tags-rebuilt.dx"
done
for module in alias-tags alias-tags-rebuilt; do
  {
    echo '(module (func (export "func"))) (register "unused")'
    echo '(module (tag (export "notify") (param i64))) (register "events")'
    binary_module "$module"
    echo '(register "first")'
    binary_module "$module"
    echo '(register "second")'
    cat "$fixtures/tag-alias.wast"
  } >>"$work/check.wast"
done

wasm-tools parse - -o "$work/throwing.wasm" <<'WAT'
(module
  (import "host" "seen" (func $seen (param i32) (result i32)))
  (import "host" "wide" (func $wide (param i64) (result i64)))
  (import "host" "event" (tag $host (param i32 i64)))
  (tag $local (export "local") (param i64))
  (func (export "emit") (param i32 i64) (result i32)
    i32.const 7 call $seen local.get 0 call $seen local.get 1 call $wide throw $host
    i32.const 9 call $seen drop)
  (func (export "discard") (param i32)
    i32.const 10 local.get 0 i32.div_s i64.const 5 throw $local)
  (func (export "maybe") (param i32 i64) (result i32)
    local.get 0 if local.get 1 throw $local end i32.const 42))
WAT
recover throwing throwing-rebuilt emit maybe discard local
for module in throwing throwing-rebuilt; do
  {
    cat "$fixtures/throw-host.wast"
    binary_module "$module" '$subject'
    cat "$fixtures/throw.wast"
  } >>"$work/check.wast"
done

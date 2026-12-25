wasm-tools parse - -o "$work/reexports.wasm" <<'WAT'
(module
  (import "providers" "put" (func $put (param i32)))
  (import "providers" "unused" (global i32))
  (import "providers" "sample" (func $sample (param f32 f64) (result f64)))
  (import "providers" "split" (func $split (param i64) (result i64 i32)))
  (import "providers" "count" (func $count (param i32) (result i32)))
  (export "record" (func $put)) (export "alias" (func $put))
  (export "sample" (func $sample)) (export "split" (func $split)) (export "count" (func $count))
  (func (export "twice") (param i32) (result i32) local.get 0 call $count call $count))
WAT
recover reexports reexports-rebuilt record alias sample split count twice
for module in reexports reexports-rebuilt; do
  inspect provider "$module.wasm" providers record put
  inspect provider "$module.wasm" providers alias put
  for name in sample split count; do
    inspect provider "$module.wasm" providers "$name" "$name"
  done
  {
    cat "$fixtures/provider.wast"
    binary_module "$module"
    cat <<'WAST'
(assert_return (invoke "record" (i32.const 7)))
(assert_return (invoke "sample" (f32.const 1.5) (f64.const 0.75)) (f64.const 2.25))
(assert_return (invoke "split" (i64.const 9007199254740993)) (i64.const 9007199254740993) (i32.const 1))
(assert_return (invoke "twice" (i32.const 40)) (i32.const 42))
(assert_trap (invoke "alias" (i32.const -1)) "unreachable")
(assert_return (invoke $observer "visits") (i32.const 4) (i32.const 7) (i32.const 40) (i32.const 41) (i32.const -1))
WAST
  } >>"$work/check.wast"
done

wasm-tools parse - -o "$work/open-field.wasm" <<'WAT'
(module
  (type $f (sub (func (param i32))))
  (import "host" "f" (func (type $f)))
  (export "field" (func 0)))
WAT
recover open-field open-field-rebuilt
{
  echo '(module (type $f (sub (func (param i32)))) (func (export "f") (type $f))) (register "host")'
  for module in open-field open-field-rebuilt; do
    inspect provider "$module.wasm" host field f
    binary_module "$module"
    echo '(assert_return (invoke "field" (i32.const 42)))'
  done
} >>"$work/check.wast"

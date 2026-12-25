# A callback reference to an earlier group prevents recovery of the enclosing field.
opaque='(type $prior (func))
  (rec (type (array (ref null $prior))) (type $open (sub (func))))
  (type $root (sub (struct))) (type $opaque (sub final $root (struct (field (ref null $open)))))'
wasm-tools parse - -o "$work/opaque.wasm" <<WAT
(module
  (func (export "ok") (result i32) i32.const 1)
  $opaque (global (export "bad") (ref null \$opaque) (ref.null \$opaque)))
WAT
wasm-tools validate "$work/opaque.wasm"
echo 'unsupported global type at index 0' >"$work/opaque.err"
check_input "$work/opaque.wasm" 1 /dev/null "$work/opaque.err"
recover_module opaque supported ok
binary_module supported >"$work/supported.wast"
echo '(assert_return (invoke "ok") (i32.const 1))' >>"$work/supported.wast"
wasmtime wast "$work/supported.wast"

# The first requested export is valid, so any partial output would be observable.
reject_field() {
  local name=field-$1
  echo "(module (func (export \"valid\") (result i32) i32.const 1) $2)" | wasm-tools parse - -o "$work/$name.wasm"
  echo "$3" >"$work/$name.err"
  check_input "$work/$name.wasm" 1 /dev/null "$work/$name.err" valid field
}
reject_field opaque "$opaque"' (global (export "field") (ref null $opaque) (ref.null $opaque))' 'unsupported global type at index 0'
reject_field mismatch '(global (export "field") funcref (ref.null extern))' 'unsupported global type at index 0'
reject_field table "$opaque"' (table (export "field") 1 (ref null $opaque))' 'unsupported table at index 0'
reject_field global '(export "field" (global 7))' 'unknown global index'
reject_field memory '(export "field" (memory 7))' 'unsupported memory index, type, or access immediate'
reject_field tag '(export "field" (tag 7))' 'unsupported Wasm tag at index 7'

wasm-tools parse - -o "$work/mutable-seed.wasm" <<'WAT'
(module
  (global (mut i64) (i64.const 7)) (global $copy i64 (global.get 0))
  (func (export "read") (result i64) global.get $copy))
WAT
reject_recovery mutable-seed read
echo 'expected an immutable global at index 0' | cmp - "$work/mutable-seed.err"

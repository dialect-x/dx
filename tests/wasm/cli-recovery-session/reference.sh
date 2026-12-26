# Recover reference globals with no exports and expose them in the next edit.
reference_globals='
  (type $unary (func (param i32) (result i32)))
  (func $inc (type $unary) local.get 0 i32.const 1 i32.add)
  (global $target (ref $unary) (ref.func $inc))
  (global $copy (mut (ref null $unary)) (global.get $target))
  (global $empty (ref null $unary) (ref.null $unary))
  (global $packed (ref eq) (ref.i31 (i32.const -3)))'
printf '(module %s)' "$reference_globals" | wasm-tools parse - -o "$work/reference-globals.wasm"
"${engine[@]}" "$work/recover.wasm" <"$work/reference-globals.wasm" >"$work/reference-globals.dx"
compile_edit reference-globals --empty
{
  cat "$work/reference-globals.dx"
  printf '\n  (export "target" (global target)) (export "copy" (global copy))\n  (export "empty" (global empty)) (export "packed" (global packed))'
} >"$work/reference-global-probe.dx"
compile_edit reference-global-probe
printf '(module %s\n  (export "target" (global $target)) (export "copy" (global $copy))\n  (export "empty" (global $empty)) (export "packed" (global $packed)))' "$reference_globals" |
  wasm-tools parse - -o "$work/reference-global-original.wasm"

{
  binary_module reference-globals-rebuilt
  for name in reference-global-original reference-global-probe-rebuilt; do
    "${engine[@]}" "$work/check.wasm" --identity <"$work/$name.wasm"
    binary_module "$name"
    cat "$fixtures/reference.wast"
  done
} >>"$work/check.wast"

# Whole-module recovery reports unsupported globals even when none are exported.
reject_reference_global() {
  local name=reference-global-rejection-$1 status=0
  printf '(module %s)' "$2" | wasm-tools parse - -o "$work/$name.wasm"
  "${engine[@]}" "$work/recover.wasm" <"$work/$name.wasm" >"$work/$name.out" 2>"$work/$name.err" || status=$?
  [[ $status == 1 && ! -s $work/$name.out ]] || exit 1
  printf '%s\n' "$3" | cmp - "$work/$name.err"
}

# Reuse the opaque record type from the preceding group selection cases.
reject_reference_global 0 '(global anyref (any.convert_extern (ref.null any)))' 'unsupported global initializer at byte 13'
reject_reference_global 1 '(global anyref (any.convert_extern (global.get 0)))' 'unsupported global initializer at byte 13'
reject_reference_global 2 '(global (ref any) (any.convert_extern (ref.null extern)))' 'unsupported global initializer at byte 14'
reject_reference_global 3 '(global externref (any.convert_extern (ref.null extern)))' 'unsupported global initializer at byte 13'
reject_reference_global 4 '(global nullref (ref.null eq))' 'unsupported global type at index 0'
reject_reference_global 5 '(global (ref none) (ref.null none))' 'unsupported global type at index 0'
reject_reference_global 6 '(global nullexternref (ref.null extern))' 'unsupported global type at index 0'
reject_reference_global 7 '(global nullexternref (ref.null none))' 'unsupported global type at index 0'
reject_reference_global 8 "$opaque"' (global (ref null $opaque) (ref.null $opaque))' 'unsupported global type at index 0'
reject_reference_global 9 '(global i32 (i32.wrap_i64 (i64.const 0)))' 'unsupported global initializer at byte 13'

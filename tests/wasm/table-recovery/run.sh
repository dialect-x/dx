source "$work/recovery.sh"
build_checker
"${engine[@]}" "$work/check.wasm" >"$work/invalid"
while IFS='|' read -r name message wat; do
  echo "$wat" | wasm-tools parse - -o "$work/$name.wasm"
  reject_recovery "$name" bad
  echo "$message" | cmp - "$work/$name.err"
done <"$work/invalid"

for name in factory provider client segment; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
done
recover_source provider provider-cells cells
recover_source client client-all
recover_source segment segment-all
for i31_fixture in provider client transfer; do
  wasm-tools parse "$fixtures/i31-$i31_fixture.wat" -o "$work/i31-$i31_fixture.wasm"
done
recover_source i31-provider i31-provider-slots slots
recover_source i31-client i31-client-all
recover_source i31-client i31-client-read read
recover_source i31-transfer i31-transfer-all

wasm-tools parse "$fixtures/external.wat" -o "$work/external.wasm"
recover_source external external-read read
recover_source external external-all
grep -Eq '\(table [^ ]+ extern/T 2 :init \(global/get ' "$work/external-all.dx"

source "$fixtures/typed.sh"
prepare_typed
compile_recovered provider-cells client-all segment-all "${typed_names[@]}" \
  i31-provider-slots i31-client-all i31-client-read i31-transfer-all external-read external-all
while IFS='|' read -r name type; do
  echo "(module (table (export \"cells\") 4 5 $type))" | wasm-tools parse - -o "$work/$name.wasm"
done <<'WAT'
records|structref
arrays|arrayref
integers|i31ref
required|(ref eq) (ref.i31 (i32.const 0))
WAT

{
  check_placement
  check_typed
  check_seeds
  binary_module factory
  echo '(register "factory")'
  cat "$fixtures/values.wast"
  for client in client client-all; do
    for provider in provider provider-cells; do
      echo '(register "m" $values)'
      binary_module "$provider"
      echo '(register "m")'
      binary_module "$client"
      echo '(register "client")'
      cat "$fixtures/identity.wast"
    done
    for other in records arrays integers required; do
      binary_module "$other"
      echo '(register "m")'
      echo '(assert_unlinkable'
      binary_module "$client"
      echo '"incompatible import type")'
    done
  done
  cat <<'WAST'
(module
  (import "values" "items" (global (ref array)))
  (export "seed" (global 0)))
(register "m")
WAST
  for module in segment segment-all; do
    binary_module "$module"
    cat <<'WAST'
(register "segment")
(module
  (import "values" "items" (global $items (ref array)))
  (import "segment" "array" (func $array (result eqref)))
  (import "segment" "slot" (func $slot (result eqref)))
  (func (export "same") (result i32 i32)
    call $array global.get $items ref.eq
    call $slot global.get $items ref.eq))
(assert_return (invoke "same") (i32.const 1) (i32.const 1))
WAST
  done
} >"$work/check.wast"
wasmtime wast -W gc=y,function-references=y "$work/check.wast"

source "$fixtures/i31.sh"
source "$fixtures/external.sh"

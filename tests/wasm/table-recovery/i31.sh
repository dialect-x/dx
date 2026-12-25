for i31_fixture in provider client transfer; do
  wasm-tools parse "$fixtures/i31-$i31_fixture.wat" -o "$work/i31-$i31_fixture.wasm"
done
recover_source i31-provider i31-provider-slots slots
recover_source i31-client i31-client-all
recover_source i31-client i31-client-read read
recover_source i31-transfer i31-transfer-all
compile_recovered i31-provider-slots i31-client-all i31-client-read i31-transfer-all

i31_link_provider() {
  binary_module "$1"
  cat <<'WAST'
(register "i31-provider")
(module
  (import "i31-provider" "slots" (table $slots 2 3 i31ref))
  (export "slots" (table $slots))
  (global (export "seed") i32 (i32.const -41)))
(register "m")
WAST
}

{
  for i31_provider in i31-provider i31-provider-slots; do
    for i31_client in i31-client i31-client-all; do
      i31_link_provider "$i31_provider"
      binary_module "$i31_client" '$i31-client'
      cat "$fixtures/i31-client.wast"
      echo '(register "m" $i31-wrong) (assert_unlinkable'
      binary_module "$i31_client"
      echo '  "incompatible import type")'
    done
    i31_link_provider "$i31_provider"
    binary_module i31-client-read
    cat <<'WAST'
(register "i31-selected")
(module
  (import "i31-selected" "read" (func $read (param i32) (result i31ref)))
  (func (export "signed") (result i32) i32.const 1 call $read i31.get_s))
(assert_return (invoke "signed") (i32.const 0))
WAST
  done
  for i31_module in i31-transfer i31-transfer-all; do
    binary_module "$i31_module"
    cat "$fixtures/i31-transfer.wast"
  done
} >"$work/i31-check.wast"
wasmtime wast -W gc=y,function-references=y "$work/i31-check.wast"

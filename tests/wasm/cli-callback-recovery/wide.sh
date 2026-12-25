# Diagnose an incorrect index width at the instruction that consumes it.
wrong_width() {
  local name=width-$1
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module
  (type (func)) (table i64 1 funcref) (table 1 funcref) (elem func)
  (func (export "bad") $3))
WAT
  reject_recovery "$name" bad
  printf 'unsupported operand type at instruction %s\n' "$2" | cmp - "$work/$name.err"
}
wrong_width get 1 'i32.const 0 table.get 0 drop'
wrong_width fill 3 'i64.const 0 ref.null func i32.const 1 table.fill 0'
wrong_width size 1 'table.size 0 i32.eqz drop'
wrong_width call 1 'i32.const 0 call_indirect (type 0)'
wrong_width copy 3 'i64.const 0 i32.const 0 i64.const 1 table.copy 0 1'
wrong_width init 3 'i64.const 0 i64.const 0 i32.const 1 table.init 0 0'

for name in wide-provider wide-consumer; do
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  recover "$name" "$name-rebuilt"
done

for consumer in wide-consumer wide-consumer-rebuilt; do
  provider=wide-provider
  if [[ $consumer == wide-consumer ]]; then provider=wide-provider-rebuilt; fi
  {
    binary_module "$provider"
    cat <<'WAST'
(register "provider")
(module
  (import "provider" "slots" (table $slots i64 3 5 funcref))
  (export "slots" (table $slots))
  (global (export "base") i64 (i64.const 1)))
(register "host")
WAST
    binary_module "$consumer" '$consumer'
    cat "$fixtures/wide.wast"
  } >>"$work/check.wast"
done

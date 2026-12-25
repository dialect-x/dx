prepare_locals() {
  local mode op scenario name
  wasm-tools parse -o "$work/unused.wasm" <<'WAT'
(module
  (type $base (sub (func)))
  (func (type $base))
  (func (export "ok") (result i32) i32.const 42))
WAT
  recover_source unused unused-all
  recover_source unused unused-selected ok
  grep -Fq ':wasm/open' "$work/unused-all.dx"
  if grep -Fq ':wasm/open' "$work/unused-selected.dx"; then exit 1; fi
  pending+=(unused-all unused-selected)
  for mode in call tail; do
    op=call_ref
    if [[ $mode == tail ]]; then op=return_call_ref; fi
    for scenario in child nullable base empty bad narrow; do
      name=$mode-$scenario
      "${engine[@]}" "$work/check.wasm" "$op" "$scenario" | wasm-tools parse -o "$work/$name.wasm"
      case $scenario in
        bad|narrow)
          reject_recovery "$name" run
          if [[ $scenario == bad ]]; then
            echo 'unsupported operand type at instruction 4'
          else
            echo 'unsupported function signature or mismatched tail call results'
          fi | cmp - "$work/$name.err"
          continue ;;
        base) recover_source "$name" "$name-rebuilt" ;;
        *) recover_source "$name" "$name-rebuilt" run ;;
      esac
      if [[ $scenario != empty ]]; then
        grep -Fq ':wasm/open :wasm/parent ' "$work/$name-rebuilt.dx"
        grep -Fq ':wasm/type ' "$work/$name-rebuilt.dx"
      fi
      pending+=("$name-rebuilt")
    done
  done
}

check_locals() {
  local mode op scenario name suffix
  for name in unused-all unused-selected; do
    binary_module "$name"
    echo '(assert_return (invoke "ok") (i32.const 42))'
  done
  for mode in call tail; do
    op=call_ref
    if [[ $mode == tail ]]; then op=return_call_ref; fi
    for scenario in child nullable base empty; do
      name=$mode-$scenario
      if [[ $scenario != empty ]]; then
        wasm-tools print "$work/$name-rebuilt.wasm" >"$work/$name-rebuilt.wat"
        grep -Fq '(sub final 1 (func (param anyref)' "$work/$name-rebuilt.wat"
        grep -Eq "^[[:space:]]+$op 0$" "$work/$name-rebuilt.wat"
      fi
      for suffix in '' -rebuilt; do
        binary_module "$name$suffix"
        cat <<'WAST'
(register "local")
(module
  (import "local" "run" (func $run (param eqref) (result anyref)))
  (func (export "empty") ref.null eq call $run drop)
  (func (export "null") (result i32) ref.null eq call $run ref.cast (ref i31) i31.get_s)
  (func (export "value") (result i32) i32.const 42 ref.i31 call $run ref.cast (ref i31) i31.get_s))
WAST
        if [[ $scenario == empty ]]; then
          echo '(assert_trap (invoke "empty") "null")'
        else
          echo '(assert_return (invoke "null") (i32.const 1))'
          echo '(assert_return (invoke "value") (i32.const 0))'
        fi
      done
    done
  done
}

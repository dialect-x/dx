variance_case() {
  local family=$1 op=$2 scenario=$3 error=${4-} name=$1-$2-$3
  "${engine[@]}" "$work/check.wasm" "$family" "$op" "$scenario" | wasm-tools parse -o "$work/$name.wasm"
  if [[ -n $error ]]; then
    reject_recovery "$name" run
    if [[ $error == signature ]]; then
      echo 'unsupported function signature or mismatched tail call results'
    else
      echo "unsupported operand type at instruction $error"
    fi | cmp - "$work/$name.err"
  else
    recover_source "$name" "$name-rebuilt" run
    pending+=("$name-rebuilt")
    variance_cases+=("$name")
  fi
}

prepare_variance() {
  local op scenario
  variance_cases=()
  for op in call_ref return_call_ref; do
    for scenario in value null empty-value empty-null; do variance_case argument "$op" "$scenario"; done
    variance_case argument "$op" bad 5
    variance_case argument "$op" empty-bad 5
    for scenario in value null deep pair-eq pair-any empty; do variance_case result "$op" "$scenario"; done
  done
  for scenario in narrow-eq narrow-null narrow-extern; do variance_case argument call_ref "$scenario" 3; done
  variance_case result return_call_ref empty-narrow signature
  variance_case result call_ref narrow 2
  variance_case result return_call_ref narrow signature
  for scenario in unrelated final nullable wide-middle wide-child; do variance_case result call_ref "$scenario" 1; done
}

# Check each operand independently, including both effects before a null callee traps.
argument_checks() {
  local scenario=$1
  case $scenario in
    empty-*) echo '(assert_trap (invoke "run") "null")' ;;
    value) scalar_result 9 ;;
    null) scalar_result 17 ;;
    *) echo "Unknown argument case $scenario" >&2; exit 1 ;;
  esac
  if [[ $scenario == *value ]]; then
    echo '(assert_return (get $trace "count") (i32.const 2))'
    echo '(assert_return (get $trace "first") (i32.const 9))'
    echo '(assert_return (get $trace "second") (i32.const 17))'
  else
    echo '(assert_return (get $trace "count") (i32.const 1))'
    echo '(assert_return (get $trace "first") (i32.const 17))'
  fi
}

scalar_result() {
  local op='ref.cast (ref i31) i31.get_s' expected=$1
  if [[ $expected == null ]]; then op=ref.is_null; expected=1; fi
  cat <<WAST
(register "scalar")
(module
  (import "scalar" "run" (func \$run (result anyref)))
  (func (export "value") (result i32) call \$run $op))
(assert_return (invoke "value") (i32.const $expected))
WAST
}

result_checks() {
  local type=eqref
  case $1 in
    empty) echo '(assert_trap (invoke "run") "null")' ;;
    null) scalar_result null ;;
    value|deep) scalar_result 12 ;;
    pair-*)
      if [[ $1 == pair-any ]]; then type=anyref; fi
      cat <<WAST
(register "pair")
(module
  (import "pair" "run" (func \$run (result i32 $type)))
  (func (export "values") (result i32 i32) call \$run ref.cast (ref i31) i31.get_s))
(assert_return (invoke "values") (i32.const 7) (i32.const 12))
WAST
      ;;
    *) echo "Unknown result case $1" >&2; exit 1 ;;
  esac
}

check_variance() {
  local name family op scenario suffix
  for name in "${variance_cases[@]}"; do
    IFS=- read -r family op scenario <<<"$name"
    if [[ $op == return_call_ref && $scenario != empty* ]]; then
      wasm-tools print "$work/$name-rebuilt.wasm" >"$work/$name-rebuilt.wat"
      grep -Eq '^[[:space:]]+return_call ' "$work/$name-rebuilt.wat"
    fi
    for suffix in '' -rebuilt; do
      if [[ $family == argument ]]; then cat "$fixtures/observe.wast"; fi
      binary_module "$name$suffix"
      if [[ $family == argument ]]; then argument_checks "$scenario"; else result_checks "$scenario"; fi
    done
  done
}

source "$work/recovery.sh"
validate_recovery+=(--features stack-switching)
build_checker handler.dx

expect_failure() {
  local name=$1 message=$2 entry=${3-run} status=0
  "${engine[@]}" "$work/recover.wasm" "$entry" <"$work/$name.wasm" >"$work/$name.out" 2>"$work/$name.err" || status=$?
  if [[ $status != 1 || -s $work/$name.out ]] || ! printf '%s\n' "$message" | cmp - "$work/$name.err"; then
    echo "Unexpected recovery result for $name (exit $status)" >&2
    cat "$work/$name.err" >&2
    exit 1
  fi
}

check_generations() {
  local name=$1 rounds=$2 before=$1 after round
  shift 2
  wasm-tools parse "$fixtures/$name.wat" -o "$work/$name.wasm"
  "${validate_recovery[@]}" "$work/$name.wasm"
  for ((round = 0; round <= rounds; round++)); do
    if ((round)); then
      after=$name-$round
      recover_module "$before" "$after" "$@"
      "${engine[@]}" --dir "$work::." "$work/check.wasm" "$name" "$after.dx"
      before=$after
    fi
    {
      binary_module "$before"
      echo '(assert_return (invoke "run") (i32.const 42))'
      case $name in
        open) echo '(assert_return (invoke "pause") (i32.const 42))' ;;
        variance) echo '(assert_trap (invoke "empty") "null reference")' ;;
        recursive)
          cat <<'WAST'
(assert_return (invoke "plain") (i32.const 7))
(assert_return (invoke "inside") (i32.const 40))
(assert_trap (invoke "outside") "indirect call type mismatch")
WAST
          ;;
      esac
    } >>"$work/check.wast"
  done
}

check_generations bound 1 run
check_generations open 2
check_generations recursive 2
check_generations switch 2 run
check_generations variance 2
source "$fixtures/limits.sh"
source "$fixtures/variance.sh"
source "$fixtures/operands.sh"
source "$fixtures/locals.sh"
source "$fixtures/generic.sh"
source "$fixtures/suspension.sh"
wasmtime wast -W stack-switching=y "$work/check.wast"

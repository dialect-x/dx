source "$work/recovery.sh" --batch
validate_recovery+=(--features stack-switching)
build_checker handler.dx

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
source "$fixtures/globals.sh"
source "$fixtures/bad-operands.sh"
source "$fixtures/generic.sh"
source "$fixtures/suspension.sh"
source "$fixtures/replies.sh"
source "$fixtures/handoff.sh"
wasmtime wast -W stack-switching=y,exceptions=y "$work/check.wast"

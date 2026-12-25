# Recover whole modules or selected exports and compile the generated dX again.
fixtures=tests/wasm/$group
validate_recovery=(wasm-tools validate)
if [[ $kind == --adapter ]]; then
  cp tools/recover.dx tools/recovery.dx "$work/"
  compile_fixture --command recover.dx recovery.dx std/*.dx >"$work/recover.wasm"
else
  "${engine[@]}" --dir tools::. --dir std::std "$selected" --std-preopen --entry recover.dx build >"$work/recover.wasm"
fi

recover_module() {
  local before=$1 after=$2
  shift 2
  "${engine[@]}" "$work/recover.wasm" "$@" <"$work/$before.wasm" >"$work/$after.dx"
  compile_fixture "$after.dx" std/*.dx >"$work/$after.wasm"
  "${validate_recovery[@]}" "$work/$after.wasm"
}
reject_recovery() {
  local before=$1 status=0
  shift
  "${validate_recovery[@]}" "$work/$before.wasm" 2>"$work/$before.validation" || status=$?
  if [[ $status != 1 ]]; then echo "Expected validation failure for $before" >&2; exit 1; fi
  status=0
  "${engine[@]}" "$work/recover.wasm" "$@" <"$work/$before.wasm" >"$work/$before.out" 2>"$work/$before.err" || status=$?
  if [[ $status != 1 || -s $work/$before.out || ! -s $work/$before.err ]]; then
    echo "Expected recovery failure for $before" >&2
    cat "$work/$before.err" >&2
    exit 1
  fi
}

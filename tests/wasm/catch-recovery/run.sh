source "$work/recovery.sh"
build_checker
inspect() {
  "${engine[@]}" --dir "$work::." "$work/check.wasm" "$@"
}

wasm-tools parse "$fixtures/ordered.wat" -o "$work/ordered.wasm"
recover_module ordered ordered-rebuilt
recover_module ordered selection-rebuilt order rethrow
for module in ordered ordered-rebuilt selection-rebuilt; do
  inspect exports "$module.wasm" order rethrow
  if [[ $module == selection-rebuilt ]]; then
    inspect imports "$module.wasm" act first
  else
    inspect imports "$module.wasm" act first late
  fi
  {
    cat "$fixtures/ordered-host.wast"
    binary_module "$module" '$subject'
    cat "$fixtures/ordered.wast"
  } >>"$work/check.wast"
done

wasm-tools parse "$fixtures/catching.wat" -o "$work/catching.wasm"
names=(run no-trap-catch propagate throw-null protected-trap tagged mixed)
recover_module catching catching-rebuilt "${names[@]}"
inspect exports catching-rebuilt.wasm "${names[@]}"
for module in catching catching-rebuilt; do
  {
    cat "$fixtures/catching-host.wast"
    binary_module "$module" '$subject'
    cat "$fixtures/catching.wast"
    index=0
    for mode in 0 1 2 3 0 3 0 1 3 4; do
      printf '(assert_return (invoke $host "visit" (i32.const %d)) (i32.const %d))\n' "$index" "$mode"
      index=$((index + 1))
    done
  } >>"$work/check.wast"
done
source "$fixtures/legacy.sh"
wasmtime wast -W exceptions=y "$work/check.wast"

invalid_handler() {
  local name=handler-$1
  wasm-tools parse - -o "$work/$name.wasm" <<WAT
(module (tag \$event $2) (func (export "bad") (result i32)
  (block (result i32) (try_table (result i32) $3 i32.const 42))))
WAT
  reject_recovery "$name" bad
  echo "$4" | cmp - "$work/$name.err"
}
mismatch='branch values do not match the label at depth 0'
invalid_handler wide '(param i64)' '(catch $event 0)' "$mismatch"
invalid_handler empty '' '(catch $event 0)' "$mismatch"
invalid_handler reference '' '(catch_all_ref 0)' "$mismatch"
invalid_handler depth '(param i32)' '(catch $event 9)' 'branch depth exceeds enclosing labels'

source "$fixtures/table.sh"

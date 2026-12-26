build_trace
build_driver known-branches/check
"${engine[@]}" --dir "$work::." "$work/check.wasm"
build_driver known-branches/effects module
cp tests/wasm/known-branches/{guarded,logical,decisions,constructor,lookup,lookup-loop}.dx "$work/"
branches=(direct false-first true-first always positive)
constant=(discard never negative)
if [[ $group != "$suite" ]]; then
  for name in "${branches[@]}" "${constant[@]}"; do export_provider "$name" choose; done
  for name in guarded logical decisions; do
    case $name in
      guarded) entries=(choose pair-case single negated logic discarded risky) ;;
      logical) entries=(first second early capture risky negated nested setup) ;;
      decisions) entries=(choose early risky both capture) ;;
    esac
    for entry in "${entries[@]}"; do printf '(export "%s" %s)\n' "$entry" "$entry"; done >>"$work/$name.dx"
  done
fi
pair_inputs=(std/{pair,equal,hash,order,bool}.dx)
compile_provider guarded "${pair_inputs[@]}"
compile_provider constructor "${pair_inputs[@]}"
compile_provider lookup std/*.dx
compile_provider lookup-loop std/*.dx
if [[ $kind == --adapter ]]; then
  for name in "${branches[@]}" "${constant[@]}" decisions; do compile_provider "$name" "${pair_inputs[@]}"; done
  for name in empty folded matched logical; do compile_provider "$name"; done
else
  compile_batch "${branches[@]}" "${constant[@]}" decisions empty folded matched logical
fi
for name in false-first true-first; do cmp "$work/direct.wasm" "$work/$name.wasm"; done
# Only command builds fold constant guards and eliminate unused imports.
if [[ $group != "$suite" ]]; then
  for name in always positive; do cmp "$work/direct.wasm" "$work/$name.wasm"; done
  for name in never negative; do cmp "$work/discard.wasm" "$work/$name.wasm"; done
  cmp "$work/empty.wasm" "$work/folded.wasm"
  cmp "$work/empty.wasm" "$work/matched.wasm"
fi

# Modules retain declared imports while stripped commands must link without them.
branch_start() {
  if [[ $group == "$suite" ]]; then
    echo '(assert_return (invoke "main") (i32.const 0))'
  else
    echo '(assert_return (invoke "_start"))'
  fi
}
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module effects '$effects'
  for name in "${branches[@]}" "${constant[@]}"; do
    binary_module "$name"
    echo '(assert_return (invoke "choose" (i32.const -1)) (i32.const 42))'
    value=13
    if [[ $name == discard || $name == never || $name == negative ]]; then value=42; fi
    echo "(assert_return (invoke \"choose\" (i32.const 0)) (i32.const $value))"
  done
  if [[ $group == "$suite" ]]; then
    echo '(module (func (export "missing") unreachable)) (register "absent")'
  fi
  for name in folded matched; do binary_module "$name"; branch_start; done
  if [[ $group == "$suite" ]]; then
    echo '(module (func (export "missing") (result i32) unreachable)) (register "absent")'
  fi
  binary_module guarded '$guards'
  cat <<'EOF'
(assert_return (invoke "choose" (i32.const 0)) (i32.const 3))
(assert_return (invoke "choose" (i32.const 1)) (i32.const 41))
(assert_return (invoke "choose" (i32.const 2)) (i32.const 5))
(assert_return (invoke "choose" (i32.const 3)) (i32.const 6))
EOF
  branch_start
  cat tests/wasm/known-branches/guards.wast
  binary_module constructor
  cat tests/wasm/known-branches/constructor.wast
  # Match the recursive function types dX uses to distinguish boolean results from integers.
  for flag in 0 -1; do
    echo '(register "host" $trace)'
    if [[ $group == "$suite" ]]; then
      echo '(module (func (export "branch") (result i32) unreachable)) (register "absent")'
    fi
    binary_module decisions
    cat <<EOF
(assert_return (invoke "choose" (i32.const $flag)) (i32.const 2))
(assert_return (invoke "early" (i32.const $flag)) (i32.const $((flag ? 3 : 4))))
(assert_return (invoke "risky" (i32.const 1)) (i32.const 6))
(assert_trap (invoke "risky" (i32.const 0)) "integer divide by zero")
(assert_return (invoke "both" (i32.const $flag)) (i32.const 17))
(assert_return (invoke "capture" (i32.const $flag)) (i32.const 10))
(assert_return (invoke \$effects "decisions" (i32.const $flag)) (i32.const 1))
(module
  (rec (type (func (param i32) (result i32))) (type (func (param i32 i64))))
  (import "host" "mark" (func \$mark (param i32) (result i32)))
  (func (export "observe") (type 0)
    local.get 0 call \$mark drop i32.const $flag))
(register "host")
EOF
    if [[ $group == "$suite" ]]; then
      echo '(module (rec (type (func (result i32))) (type (func (param i64)))) (func (export "missing") (type 0) unreachable)) (register "absent")'
    fi
    binary_module logical
    branch_start
    cat <<EOF
(assert_return (invoke "first") (i32.const 0))
(assert_return (invoke "second") (i32.const 1))
(assert_return (invoke "early") (i32.const $((flag ? 4 : 7))))
(assert_return (invoke "capture" (i32.const $flag)) (i32.const 0))
(assert_return (invoke "risky" (i32.const 42)) (i32.const 0))
(assert_trap (invoke "risky" (i32.const 0)) "integer divide by zero")
(assert_return (invoke "negated" (i32.const $flag)) (i32.const 1))
(assert_return (invoke "nested" (i32.const $flag)) (i32.const 0))
(assert_return (invoke "setup" (i32.const 1)) (i32.const 0))
(assert_trap (invoke "setup" (i32.const 0)) "integer divide by zero")
(assert_return (invoke \$effects "logical" (i32.const $flag)) (i32.const 1))
EOF
  done
} >"$work/branches.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/branches.wast"

# The loop fits only if each iteration avoids allocating an option.
{
  binary_module trace
  echo '(register "host")'
  binary_module effects '$effects'
  binary_module lookup-loop '$loop'
  binary_module lookup
  cat tests/wasm/known-branches/lookup.wast
} >"$work/lookup.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y -C collector=null \
  -O gc-heap-initial-size=131072,gc-heap-reservation=131072,gc-heap-may-move=n "$work/lookup.wast"

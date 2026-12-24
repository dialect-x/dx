build_trace
cp tests/wasm/known-selection/select-{choice,loop,eager}.dx "$work/"
export_provider select-choice first second captured trap-before trap-after discard capture snapshot twice
if [[ $group != "$suite" ]]; then
  for name in setup leave-early trap-test nested; do
    printf '(export "%s" %s)\n' "$name" "$name" >>"$work/select-loop.dx"
  done
fi
if [[ $kind == --adapter ]]; then
  for name in select-choice select-loop select-eager; do compile_provider "$name"; done
else
  compile_batch select-choice select-loop select-eager
fi
build_driver known-selection/check module

# Give each flag fresh state for the snapshot and the outer loop.
for flag in 0 -1; do
  if [[ $flag == 0 ]]; then
    first=4 first_trace=called second_trace=skipped captured=8 loop_flag=0 leave=4 loop_trace=stopped
  else
    first=8 first_trace=prefix second_trace=called captured=6 loop_flag=1 leave=3 loop_trace=continued
  fi
  {
    if [[ $group == "$suite" ]]; then
      echo '(module (func (export "choice") (result i32) unreachable) (func (export "body") unreachable))'
      echo '(register "absent")'
    fi
    binary_module trace '$trace'
    echo '(register "host" $trace)'
    binary_module check '$checks'
    binary_module select-choice '$choice'
    binary_module select-eager '$eager'
    echo '(register "host" $checks)'
    binary_module select-loop '$loop'
    cat <<EOF
(assert_return (invoke \$choice "first" (i32.const $flag)) (i32.const $first))
(assert_return (invoke \$checks "$first_trace") (i32.const 1))
(assert_return (invoke \$choice "second" (i32.const $flag)) (i32.const 4))
(assert_return (invoke \$checks "$second_trace") (i32.const 1))
(assert_return (invoke \$choice "captured" (i32.const $flag)) (i32.const $captured))
(assert_return (invoke \$checks "captured") (i32.const 1))
(assert_trap (invoke \$choice "trap-before" (i32.const 0)) "integer divide by zero")
(assert_trap (invoke \$choice "trap-after" (i32.const 0)) "integer divide by zero")
(assert_return (invoke \$checks "trapped") (i32.const 1))
(assert_return (invoke \$choice "discard" (i32.const $flag)) (i32.const 0))
(assert_return (invoke \$choice "capture") (i32.const 4))
(assert_return (invoke \$checks "called") (i32.const 1))
(assert_return (invoke \$choice "snapshot" (i32.const 6)) (i32.const 2))
(assert_return (invoke \$choice "snapshot" (i32.const 9)) (i32.const 7))
(assert_return (invoke \$choice "twice" (i32.const 8)) (i32.const 2))
(assert_trap (invoke \$choice "twice" (i32.const $flag)) "integer divide by zero")
(assert_return (invoke \$checks "twice") (i32.const 1))
EOF
    if [[ $group == "$suite" ]]; then
      echo '(assert_return (invoke $loop "main") (i32.const 0))'
    else
      echo '(assert_return (invoke $loop "_start"))'
    fi
    cat <<EOF
(assert_return (invoke \$loop "setup" (i32.const $loop_flag)) (i32.const 0))
(assert_return (invoke \$loop "leave-early" (i32.const $loop_flag)) (i32.const $leave))
(assert_return (invoke \$loop "trap-test" (i32.const 1)) (i32.const 0))
(assert_trap (invoke \$loop "trap-test" (i32.const 0)) "integer divide by zero")
(assert_return (invoke \$loop "nested" (i32.const $loop_flag)) (i32.const 0))
(assert_return (invoke \$checks "$loop_trace") (i32.const 1))
EOF
    if [[ $group == "$suite" ]]; then
      echo '(assert_return (invoke $eager "main") (i32.const 0))'
    else
      echo '(assert_return (invoke $eager "_start"))'
    fi
    echo '(assert_return (invoke $checks "eager") (i32.const 1))'
  } >"$work/select-$flag.wast"
  wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/select-$flag.wast"
done

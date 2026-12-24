build_trace
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." "$work/check.wasm"
build_driver "$suite/effects" module

pure=(discarded-increment discarded-twice discarded-step discarded-capture discarded-point discarded-choice discarded-box)
effects=(arguments live capture-trace closure-effects constructor-effects identity)
references=(arguments capture-trace constructor-effects)
cases=("${pure[@]}" "${effects[@]}" "${references[@]/%/-reference}")
if [[ $group == "$suite" ]]; then
  # Modules already export public functions and retain the distinct increment alias.
  for name in "${cases[@]}"; do
    sed '/^(export "run" run)$/d; /^(export "answer" answer)$/d' "$work/$name.dx" >"$work/$name-module.dx"
    mv "$work/$name-module.dx" "$work/$name.dx"
  done
fi
compile_provider empty
if [[ $kind == --adapter ]]; then
  for name in "${cases[@]}"; do compile_provider "$name"; done
else
  compile_batch "${cases[@]}"
fi

if [[ $group != "$suite" ]]; then
  for name in "${pure[@]}"; do cmp "$work/$name.wasm" "$work/empty.wasm"; done
  for name in "${references[@]}"; do cmp "$work/$name.wasm" "$work/$name-reference.wasm"; done
fi

{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module effects '$effects'
  if [[ $group == "$suite" ]]; then
    start='(assert_return (invoke "main") (i32.const 0))'
  else
    start='(assert_return (invoke "_start"))'
  fi
  for name in "${pure[@]}"; do
    binary_module "$name"
    echo "$start"
  done
  for name in "${effects[@]}"; do
    binary_module "$name" "\$$name"
    if [[ $name == capture-trace ]]; then
      echo "$start"
      echo '(assert_return (invoke $effects "capture") (i32.const 1))'
    fi
  done
  cat "tests/wasm/$suite/calls.wast"
} >"$work/calls.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/calls.wast"

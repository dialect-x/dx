build_trace
build_driver "$suite/propagate-trace" module
build_driver "$suite/check"
cp "tests/wasm/$suite/"propagate-{lazy,mapped}.dx "$work/"
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/propagate.plan"
propagate_cases=()
while read -r name trace exit_kind reference; do
  propagate_cases+=("$name")
done <"$work/propagate.plan"
if [[ $kind == --adapter ]]; then
  for name in "${propagate_cases[@]}"; do
    compile_provider "$name" std/{pair,option,result,equal,hash,order,bool}.dx
  done
else
  compile_batch "${propagate_cases[@]}"
fi
for name in propagate-lazy propagate-mapped; do
  direct=$(wc -c <"$work/$name.wasm")
  expanded=$(wc -c <"$work/$name-expanded.wasm")
  if (( direct > expanded )); then
    echo "$name produced $direct bytes compared with $expanded for its expansion" >&2
    exit 1
  fi
done
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  binary_module propagate-trace '$checks'
  if [[ $group == "$suite" ]]; then
    echo '(module (func (export "missing") (export "skipped") (param i32) (result i32) unreachable)) (register "absent")'
    call='(invoke "main")'
    result='(i32.const 0)'
  else
    call='(invoke "_start")'
    result=
  fi
  while read -r name trace exit_kind reference; do
    if [[ $reference != - ]]; then cmp "$work/$name.wasm" "$work/$reference.wasm" >&2; fi
    binary_module "$name"
    if [[ $exit_kind == trap ]]; then
      echo "(assert_trap $call \"integer divide by zero\")"
    else
      echo "(assert_return $call $result)"
    fi
    if [[ $trace != - ]]; then
      echo "(assert_return (invoke \$checks \"$trace\") (i32.const 1))"
    fi
  done <"$work/propagate.plan"
} >"$work/propagate.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y,exceptions=y "$work/propagate.wast"

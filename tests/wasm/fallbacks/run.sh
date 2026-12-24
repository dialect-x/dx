build_trace
build_driver "$suite/check"
"${engine[@]}" --dir "$work::." "$work/check.wasm" >"$work/fallback.plan"
fallback_cases=()
while read -r name action expected; do
  if [[ $action == read ]]; then export_provider "$name" read; fi
  fallback_cases+=("$name")
done <"$work/fallback.plan"
if [[ $kind == --adapter ]]; then
  for name in "${fallback_cases[@]}"; do
    compile_provider "$name" std/{pair,option,result,equal,hash,order,bool}.dx
  done
else
  compile_batch "${fallback_cases[@]}"
fi
for name in option result; do cmp "$work/fallback-$name.wasm" "$work/fallback-direct.wasm"; done
build_driver "$suite/fallback-trace" module
{
  binary_module trace '$trace'
  echo '(register "host" $trace)'
  if [[ $group == "$suite" ]]; then
    echo '(module (func (export "missing") (param i32) (result i32) unreachable)) (register "absent")'
  fi
  binary_module fallback-trace '$events'
  while read -r name action a b c; do
    binary_module "$name"
    case $action in
      run)
        if [[ $group == "$suite" ]]; then echo '(assert_return (invoke "main") (i32.const 0))'
        else echo '(assert_return (invoke "_start"))'; fi ;;
      trap)
        if [[ $group == "$suite" ]]; then echo '(assert_trap (invoke "main") "integer divide by zero")'
        else echo '(assert_trap (invoke "_start") "integer divide by zero")'; fi ;;
      read)
        if [[ -z $a ]]; then
          cat "tests/wasm/$suite/$name.wast"
          continue
        fi
        echo '(assert_return (invoke "read" (i32.const 1) (i32.const 7)) (i32.const 42))'
        echo "(assert_return (invoke \"read\" (i32.const 0) (i32.const 7)) (i32.const $a))"
        c=$((a-1))
        a=1
        b=0 ;;
      *) exit 1 ;;
    esac
    if [[ -n $c ]]; then
      echo "(assert_return (invoke \$events \"three\" (i32.const $a) (i32.const $b) (i32.const $c)) (i32.const 1))"
    else
      echo "(assert_return (invoke \$events \"two\" (i32.const $a) (i32.const $b)) (i32.const 1))"
    fi
  done <"$work/fallback.plan"
} >"$work/fallback.wast"
wasmtime wast -W gc=y,function-references=y,tail-call=y "$work/fallback.wast"
